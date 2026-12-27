"""The rally saloon: four doors, four driven wheels, a tall wing. An original design.
blender --background --factory-startup --python tools/blender/rally.py -- [--views chase,front34] [--export]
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
# Keep in step with PLAYER_SPECS.rally in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.37, x=.80, r=.33, w=.245)
REAR = dict(z=1.30, x=.80, r=.33, w=.245)
ARCHES = ((.342, FRONT["z"], .375), (.342, REAR["z"], .375))
FLOOR_Y = .23
CHROME = "mirror"


# ---------- body ----------

SHELL = Shell(
    [-2.14, -2.02, -1.76, -1.37, -1.00, -.80, -.28, .24, .86, 1.08, 1.30, 1.62, 1.96, 2.16],
    [
        ([0] * 14,
         [.735, .775, .830, .885, .925, .945, .950, .954, .961, .972, .985, 1.000, 1.010, 1.005]),
        ([.26, .28, .30, .31, .31, .31, .31, .31, .31, .31, .31, .31, .30, .30],
         [.733, .772, .826, .880, .919, .938, .944, .949, .957, .969, .982, .997, 1.007, 1.003]),
        ([.56, .60, .64, .665, .67, .675, .675, .675, .675, .675, .67, .66, .65, .64],
         [.725, .765, .818, .870, .906, .922, .925, .929, .942, .957, .972, .988, .998, .994]),
        ([.68, .73, .765, .785, .785, .780, .778, .780, .790, .800, .800, .790, .765, .745],
         [.713, .757, .814, .866, .894, .901, .902, .909, .932, .950, .964, .974, .980, .976]),
        ([.76, .82, .860, .875, .868, .858, .855, .857, .869, .878, .880, .868, .838, .810],
         [.680, .722, .775, .822, .844, .851, .855, .864, .889, .906, .917, .924, .927, .922]),
        ([.80, .855, .897, .910, .898, .889, .886, .888, .900, .910, .914, .901, .871, .843],
         [.610, .640, .682, .718, .738, .748, .757, .769, .796, .814, .824, .832, .837, .834]),
        ([.815, .865, .900, .908, .888, .873, .868, .871, .892, .906, .910, .900, .872, .848],
         [.480, .480, .480, .485, .480, .475, .475, .478, .490, .500, .505, .515, .540, .560]),
        ([.805, .855, .885, .893, .875, .861, .856, .859, .878, .891, .895, .885, .855, .830],
         [.340, .330, .320, .315, .305, .300, .300, .300, .305, .315, .325, .340, .370, .390]),
        ([.770, .820, .855, .865, .850, .838, .834, .837, .852, .864, .866, .850, .815, .790],
         [.230, .215, .200, .190, .185, .185, .185, .185, .190, .195, .205, .230, .270, .290]),
    ],
    {0: .22, 1: .15, 2: .05, 12: -.04, 13: -.10})


def body_ids(i, j):
    if 5 <= i <= 10 and j <= 1:
        return None  # cabin
    if j <= 1:
        return "hood" if i <= 4 else "bootlid"
    if i <= 1 and j >= 4:
        return "cornerF"
    if i >= 12 and j >= 5:
        return "cornerR"
    if i <= 4:
        return "fender"
    return "door" if i <= 6 else "reardoor" if i == 7 else "quarter"


def build_body():
    panels, whole = cage(
        SHELL.rows(), body_ids,
        crease_cols={2: .45, 3: .35, 4: .10, 5: .88, 6: .1, 7: .6, 8: 1}, crease_rows={12: .3}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .70 and -.82 < -f.calc_center_median().y < 1.62], context="FACES")
    road.cut_arches(whole, ARCHES, flare=.030)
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
        if name in ("hood", "bootlid"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.0025)
            continue
        road.cut_arches(bm, ARCHES, flare=.030)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0008, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0008, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r + .002, .50, .87)
            # Black extension riveted round the arch: it keeps gravel off the paint.
            points = []
            for k in range(45):
                a = 1.22 + (TAU - 2.44) * k / 44
                py, pz = y - r * math.cos(a), z + r * math.sin(a)
                points.append((py, pz, SHELL.side_x(py, pz) + .026, -math.cos(a), math.sin(a)))
            follow(f"archlip{side}{z}", points, ((-.006, -.05), (-.006, .004), (0, .010), (.030, .007), (.034, -.012)), side, "trim")
    return solid


# ---------- cabin ----------

ROOF = [(-.80, .932), (-.72, .952), (-.08, 1.350), (.02, 1.381), (.26, 1.414), (.62, 1.420), (.92, 1.392), (1.50, 1.032), (1.70, .975)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.680, .672, .575, .568, .566, .566, .572, .622, .640]
    x3 = [.750, .748, .740, .738, .738, .740, .744, .740, .730]
    base = [.902, .900, .898, .901, .906, .920, .936, .974, .970]
    drop = [.012, .016, .034, .038, .040, .040, .038, .022, .008]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .14 if i < 2 else .07 if i < 4 else 0
        x1 = x2[i] - .050
        rows.append([(0, y, z), (x1 * .55, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .5, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], base[i] + .012, z + wrap), (x3[i] + .014, base[i] - .022, z + wrap)])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 6 and j <= 1:
            return "rearglass"
        if j == 3 and i in (1, 2, 3):
            return "doorglass"
        if j == 3 and i in (4, 5):
            return "sideglass"
        if 2 <= i <= 5 and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={2: .5, 3: .75, 4: .8}, crease_rows={1: .9, 2: .6, 3: .3, 5: .4, 6: .7, 7: .9, 8: .9}, level=3)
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
        # Black pillar between the doors, seals along the glass.
        foot, top = (side * .740, .915, .27), (side * .569, 1.368, .27)
        strip(f"pillar{side}", [foot, top], (0, 0, 1), .070, "trim", depth=.006, depth_dir=(side, .35, 0))
        strip(f"seal{side}", [(side * (x + .008), y + .004, z) for x, y, z in ((.748, .902, -.52), (.740, .900, -.10), (.738, .908, .30), (.742, .926, .70), (.744, .938, .88))], (0, 1, 0), .012, "trim", depth=.007, depth_dir=(side, 0, 0))
        strip(f"gutter{side}", [(side * .571, ROOF[i][1] - drop[i] + .002, ROOF[i][0] + (.07 if i < 4 else 0)) for i in (2, 3, 4, 5, 6)], (1, 0, 0), .010, "trim", depth=.006, depth_dir=(0, 1, 0))
        # Roll cage.
        tube(f"cagehoop{side}", [(side * .52, FLOOR_Y, .80), (side * .54, .95, .78), (side * .48, 1.335, .74), (0, 1.372, .74)], .019, "metal", sides=10)
        tube(f"cagefront{side}", [(side * .48, 1.335, .74), (side * .50, 1.335, .14), (side * .57, 1.02, -.42), (side * .60, .60, -.62)], .017, "metal", sides=10)
        tube(f"cagerear{side}", [(side * .48, 1.32, .74), (side * .54, .90, 1.50)], .017, "metal", sides=10, smooth_curve=False)
        tube(f"cagedoor{side}", [(side * .60, .42, -.50), (side * .56, .72, .76)], .015, "metal", sides=8, smooth_curve=False)
    tube("cagecross", [(-.50, .45, .80), (.47, 1.31, .75)], .017, "metal", sides=10, smooth_curve=False)
    for x0, x1 in ((-.50, -.02), (.04, .53)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-.70 + .12 * t) + .011 - .012 * abs(x0 + (x1 - x0) * t), -.70 + .12 * t + .11 * ((x0 + (x1 - x0) * t) / .62) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .005, "rubber", sides=6)
    strip("scuttle", [(x, .941 - .020 * (x / .6) ** 2, -.795 + .10 * (x / .62) ** 2) for x in (-.60, -.40, -.2, 0, .2, .40, .60)], (0, .2, 1), .060, "rubber", depth=.008, depth_dir=(0, 1, 0))
    # Roof intake with a mouth, and the whip antenna.
    rows = [[(0, roof_y(z) + h, z), (w * .85, roof_y(z) + h * .95, z), (w, roof_y(z) - .012, z)] for z, w, h in ((.10, .17, .050), (.14, .185, .056), (.34, .18, .042), (.54, .13, .003))]
    panels, _ = cage(rows, lambda i, j: "vent", crease_cols={1: .7}, crease_rows={0: 1}, level=2)
    c.flip_to(panels["vent"], (0, 1, 0))
    panel("roofvent", panels["vent"], "primary", gap=0, thick=.012)
    box("ventmouth", (.30, .040, .008), (0, roof_y(.13) + .020, .128), "rubber", edge=0)
    lathe("antbase", [(.020, 0), (.018, .012), (.007, .030), (0, .032)], (.20, roof_y(.80), .80), "rubber", segments=16)
    tube("antenna", [(.20, roof_y(.80) + .02, .80), (.202, 1.60, .87), (.206, 1.80, .98)], .0028, "trim", sides=6)
    # Lip over the rear window.
    strip("windowlip", [(x, roof_y(.93) + .004 - .024 * (abs(x) / .56) ** 2.5, .955) for x in (-.55, -.4, -.2, 0, .2, .4, .55)], (0, -.35, 1), .075, "primary", depth=.009, depth_dir=(0, 1, .2))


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
    rows = ((.735, 0), (.715, .018), (.664, .040), (.600, .068), (.578, .098), (.505, .122), (.470, .118), (.305, .108), (.265, .092), (.212, .030))
    grid = face(-1, rows, (0, .26, .52, .70, .90, 1), .800, .575)

    def ids(i, j):
        if i in (1, 2) and 2 <= j <= 3:
            return None  # lamps
        if i in (1, 2) and j <= 1:
            return None  # upper grille
        if i == 6 and j <= 1:
            return None  # intake
        if i == 6 and j == 3:
            return None  # fog lamps
        if i >= 8:
            return "lip"
        return "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .75, 3: .75, 4: .3, 6: .85, 7: .85, 8: .8}, crease_cols={2: .8, 3: .5, 4: .7}, level=2)
    for key, zone in (("shell", "primary"), ("lip", "trim")):
        c.flip_to(panels[key], (0, 0, -1))
        panel("nose" + key, panels[key], zone, part, gap=.0006, thick=.045, edge=.003)
    nose = lambda x: SHELL.end_z(-1, x)  # noqa: E731
    # Upper grille: a dark bed with three blades.
    box("grillebed", (.90, .13, .02), (0, .655, nose(0) + .070), "rubber", part, edge=0)
    for k in range(4):
        strip(f"blade{k}", [(x, .622 + k * .024, nose(x) - .018 - .010 * (3 - k) / 3) for x in (-.40, -.2, 0, .2, .40)], (0, 1, 0), .007, "trim", part, depth=.045, depth_dir=(0, 0, 1))
    lathe("badge", [(.030, 0), (.030, -.010), (.022, -.013), (.020, -.008), (0, -.008)], (0, .660, nose(0) - .040), CHROME, part, axis="z", segments=32)
    # Intercooler behind the big intake.
    box("cooler", (.86, .19, .03), (0, .388, nose(0) + .010), "metal", part, edge=0)
    for k in range(30):
        box(f"fin{k}", (.004, .17, .012), (-.42 + k * .029, .388, nose(0) - .010), "steel", part, edge=0)
    for k in range(3):
        strip(f"intakebar{k}", [(x, .345 + k * .042, nose(x) - .088) for x in (-.41, -.2, 0, .2, .41)], (0, 1, 0), .006, "trim", part, depth=.022, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        turn = side * -.24
        # Two projectors in a dark housing, a strip of daytime light under them.
        box(f"lampbed{side}", (.36, .125, .02), (side * .565, .652, nose(.565) + .055), "rubber", rot=(0, turn, 0), edge=0)
        for x, r in ((.485, .043), (.610, .043)):
            at = (side * x, .660, nose(x) + .010)
            lathe(f"bowl{side}{x}", [(r + .012, .040), (r + .011, -.002), (r + .005, -.008), (r, .002), (r, .012)], at, CHROME, axis="z", segments=36)
            lathe(f"lens{side}{x}", [(r + .001, .004), (r * .85, -.008), (r * .45, -.015), (0, -.017)], at, "head", axis="z", segments=32)
        box(f"daylight{side}", (.225, .010, .014), (side * .545, .608, nose(.545) - .012), "head", rot=(0, turn, 0), edge=.003, segments=1)
        box(f"blinker{side}", (.055, .060, .016), (side * .690, .642, nose(.690) + .010), "amber", rot=(0, side * -.42, 0), edge=.008)
        lathe(f"fog{side}", [(.046, .02), (.046, -.004), (.040, -.010), (.037, .0)], (side * .645, .388, nose(.645) - .040), "trim", part, axis="z", segments=30)
        lathe(f"foglens{side}", [(.038, -.001), (.02, -.007), (0, -.009)], (side * .645, .388, nose(.645) - .040), "head", part, axis="z", segments=26)
        box(f"fogbed{side}", (.17, .17, .02), (side * .645, .388, nose(.645) + .010), "rubber", part, rot=(0, turn, 0), edge=0)
        box(f"towstrap{side}", (.030, .010, .085), (side * .33, .285, nose(.33) - .125), "belt", part, rot=(.35, 0, 0), edge=.003)
    rows = [[(x, y, z) for x in (0, .25, .50, .62)] for y, z in ((.215, -2.12), (.185, -1.95), (.180, -1.45), (.185, -1.05))]
    panels, _ = cage(rows, lambda i, j: "skid", crease_rows={1: .5}, level=2)
    c.flip_to(panels["skid"], (0, -1, 0))
    panel("skid", panels["skid"], "steel", part, gap=0, thick=.010)


def build_tail(part):
    rows = ((1.005, 0), (.990, .012), (.890, .018), (.715, .022), (.690, .048), (.610, .088), (.470, .094), (.430, .080), (.310, .058), (.285, .010))
    grid = face(1, rows, (0, .28, .50, .72, .92, 1), .842, .700)

    def ids(i, j):
        if i == 2 and 2 <= j <= 3:
            return None  # lamps
        if i >= 7:
            return "lower"
        return "lid" if i <= 2 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .7, 2: .8, 3: .8, 4: .5, 6: .5, 7: .85}, crease_cols={2: .8, 4: .8}, level=2)
    for key, zone, where in (("lid", "primary", "body"), ("shell", "primary", part), ("lower", "trim", part)):
        c.flip_to(panels[key], (0, 0, 1))
        panel("tail" + key, panels[key], zone, where, gap=.0012, thick=.045, edge=.003)
    tail = lambda x: SHELL.end_z(1, x)  # noqa: E731
    for side in (-1, 1):
        turn = side * .13
        z = tail(.60)
        box(f"lampbed{side}", (.375, .200, .02), (side * .600, .795, z - .018), "rubber", rot=(0, turn, 0), edge=0)
        # Tail and brake: a wide block with a deep frame; amber and white stacked inside.
        box(f"tailbig{side}", (.170, .128, .026), (side * .672, .796, tail(.672) + .002), "tail", rot=(0, turn, 0), edge=.018, segments=4)
        box(f"tailcore{side}", (.090, .052, .008), (side * .672, .796, tail(.672) + .016), "rubber", rot=(0, turn, 0), edge=.010, segments=3)
        box(f"amber{side}", (.110, .058, .024), (side * .510, .832, tail(.510) + .004), "amber", rot=(0, turn, 0), edge=.012, segments=3)
        box(f"white{side}", (.110, .058, .024), (side * .510, .762, tail(.510) + .004), "reverse", rot=(0, turn, 0), edge=.012, segments=3)
        box(f"reflector{side}", (.120, .026, .010), (side * .640, .545, tail(.64) + .078), "tail", part, rot=(0, turn, 0), edge=.004)
        for k in range(2):
            box(f"diffuser{side}{k}", (.008, .110, .20), (side * (.12 + k * .19), .300, 2.12), "trim", part, edge=.002, segments=1, taper=(1, .75))
    box("numberboard", (.340, .130, .006), (0, .800, tail(0) + .028), "plate", edge=.002)
    box("bootgrip", (.40, .022, .020), (0, .893, tail(0) + .024), "trim", edge=.006)
    road.tailpipe("pipe", .47, .315, 2.250, .052, part)
    tube("pipein", [(.47, .315, 2.02), (.45, .30, 1.80), (.36, .26, 1.60)], .034, "rust", part, sides=10)
    lathe("tow", [(.030 + .008 * math.cos(q * TAU / 8), .008 * math.sin(q * TAU / 8)) for q in range(9)], (-.44, .360, 2.250), "caliper", part, axis="z", segments=22)


def build_wing(part):
    """A tall wing on two swept feet, with a second blade and end plates."""
    section = ((-.012, -.120), (.002, -.126), (.016, -.075), (.022, 0), (.030, .085), (.032, .118), (.023, .118), (.010, .02), (-.005, -.06), (-.012, -.120))
    span, y0, zc = .775, 1.355, 2.00
    for name, dy, dz, size in (("wing", 0, 0, 1), ("blade", -.135, .010, .62)):
        rows = [[(span * k / 5, y0 + dy + sy * size - .012 * (k / 5) ** 2, zc + dz + sz * size) for sy, sz in section] for k in range(6)]
        panels, _ = cage(rows, lambda i, j: "wing", crease_cols={0: 1, 5: .95, 6: .95, 9: 1}, level=2)
        bm = panels["wing"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(name, bm, "primary" if name == "wing" else "secondary", part)
    strip("gurney", [(x, y0 + .040 - .012 * (x / span) ** 2, zc + .118) for x in (-span, -.4, 0, .4, span)], (0, 1, 0), .018, "accent", part, depth=.004)
    for side in (-1, 1):
        prism(f"end{side}", [(-.005, -.190), (.005, -.190), (.005, .055), (-.005, .055)], .30, (side * (span + .004), y0 - .012, zc - .155), "primary", part, edge=.003)
        # Foot: swept back, thick at the deck.
        rows = [[(side * (x + dx), y, z + dz) for dx, dz in ((-.014, -w), (.014, -w), (.018, 0), (.014, w), (-.014, w), (-.018, 0), (-.014, -w))] for x, y, z, w in ((.560, .985, 1.86, .115), (.560, 1.08, 1.90, .085), (.565, 1.24, 1.97, .070), (.570, 1.352, 2.00, .075))]
        panels, _ = cage(rows, lambda i, j: "foot", crease_cols={0: .5, 1: .5, 3: .5, 4: .5}, level=1, mirror=False)
        bm = panels["foot"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"foot{side}", bm, "primary", part)


# ---------- flaps, sides, underbody ----------

def build_flaps():
    """Mud flaps hang from the origin, so the game can swing them."""
    for end, w, drop in (("F", .22, .20), ("R", .25, .25)):
        rows = [[(x, -drop * t, .012 * t * t) for x in (-w / 2, -w / 6, w / 6, w / 2)] for t in (0, .35, .7, 1)]
        panels, _ = cage(rows, lambda i, j: "flap", level=1, mirror=False)
        c.flip_to(panels["flap"], (0, 0, 1))
        panel("flap" + end, panels["flap"], "accent", f"flap_{end}", gap=0, thick=.005, edge=.001)
        box("flapclamp" + end, (w * 1.04, .018, .012), (0, -.004, .004), "metal", f"flap_{end}", edge=.002, segments=1)


def build_details(solid):
    hood = solid["hood"]

    def on_hood(x, z):
        hit = c.surface_hit(hood, x, z)
        return hit[0].z if hit else SHELL.at(SHELL.cols[0][1], z)
    # A wide low scoop over the engine, with a divider in its mouth.
    rows = []
    for z, w, h in ((-1.44, .275, .060), (-1.39, .290, .070), (-1.18, .285, .060), (-.98, .270, .030), (-.88, .250, .002)):
        y, edge_y = on_hood(0, z), on_hood(w, z)
        rows.append([(0, y + h, z), (w * .55, y + h * .985, z), (w * .88, y + h * .88, z), (w * .98, edge_y + h * .42, z), (w * 1.07, edge_y - .004, z)])
    panels, _ = cage(rows, lambda i, j: "scoop", crease_cols={2: .4}, crease_rows={0: 1}, level=2)
    c.flip_to(panels["scoop"], (0, 1, 0))
    panel("scoop", panels["scoop"], "primary", "hood_stock", gap=0, thick=.012)
    box("scoopmouth", (.49, .052, .006), (0, on_hood(0, -1.41) + .024, -1.405), "rubber", "hood_stock", edge=0)
    box("scoopsplit", (.010, .054, .03), (0, on_hood(0, -1.42) + .026, -1.420), "trim", "hood_stock", edge=0)
    for side in (-1, 1):
        for k in range(6):
            z = -1.60 + k * .046
            box(f"louvre{side}{k}", (.170, .006, .032), (side * .45, on_hood(side * .45, z) + .006, z), "trim", "hood_stock", rot=(.42, 0, side * .03), edge=.002, segments=1)
        box(f"louvrebed{side}", (.186, .003, .29), (side * .45, on_hood(side * .45, -1.485) + .001, -1.485), "rubber", "hood_stock", rot=(.13, 0, side * .03), edge=0)
        for z in (-1.98, -.90):
            lathe(f"pin{side}{z}", [(.017, -.004), (.017, .004), (.008, .006), (.006, .015), (0, .016)], (side * .47, on_hood(side * .47, z), z), "steel", "hood_stock", segments=14)
        # Mirror on a short arm, body coloured, with an indicator line.
        at = (side * .905, .985, -.50)
        rows = [[(at[0] + side * dx * s, at[1] + dy * s, at[2] + dz) for dx, dy in ((-.090, 0), (-.075, .048), (0, .060), (.080, .045), (.092, 0), (.075, -.042), (0, -.050), (-.075, -.042), (-.090, 0))] for dz, s in ((-.085, .30), (-.070, .72), (-.020, 1), (.035, 1.02), (.045, .96))]
        panels, _ = cage(rows, lambda i, j: "cap", level=2, crease_rows={3: .5, 4: 1}, mirror=False)
        bm = panels["cap"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"mirror{side}", bm, "primary")
        box(f"mirrorface{side}", (.150, .084, .004), (at[0], at[1] + .003, at[2] + .047), CHROME, rot=(0, side * -.10, 0), edge=.001, segments=1)
        box(f"mirrorarm{side}", (.10, .030, .05), (side * .795, .940, -.485), "trim", edge=.010, segments=3)
        for name, z in (("F", .10), ("R", .74)):
            y = .826 if name == "F" else .846
            x = SHELL.side_x(y, z)
            box(f"handlebed{name}{side}", (.004, .040, .150), (side * (x + .001), y, z), "rubber", rot=(0, 0, side * .30), edge=.001, segments=1)
            box(f"handle{name}{side}", (.020, .022, .165), (side * (x + .014), y + .004, z), "primary", rot=(0, 0, side * .30), edge=.007, segments=3)
        # Gravel guard along the sill, and a black skirt.
        rows = [[(side * (SHELL.side_x(.30, z) + a), y, z) for a, y in ((-.016, .345), (.016, .325), (.036, .255), (.030, .165), (-.10, .150))] for z in (-.96, -.5, 0, .5, .90)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .7, 2: .5, 3: .8}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        box(f"repeater{side}", (.010, .026, .070), (side * (SHELL.side_x(.70, -.90) + .001), .700, -.90), "amber", edge=.004)
        for k in range(3):
            y = .600 - k * .034
            box(f"wingvent{side}{k}", (.012, .014, .100), (side * (SHELL.side_x(y, -.93) + .001), y, -.925 + k * .012), "rubber", edge=.004)
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .50, .76), (side * .485, .44, a["z"]), "rubber", edge=0)
    box("fuelflap", (.006, .150, .150), (SHELL.side_x(.80, 1.70) + .002, .790, 1.70), "primary", rot=(0, .06, .15), edge=.003)
    box("floor", (1.46, .03, 1.86), (0, .175, -.02), "trim", edge=.008)
    box("floorF", (.96, .24, 1.20), (0, .36, -1.36), "rubber", edge=.02)
    box("floorR", (.96, .30, 1.20), (0, .42, 1.42), "rubber", edge=.02)
    box("shelf", (1.28, .02, .58), (0, .930, 1.30), "interior", edge=.004)
    tube("propshaft", [(0, .190, -.9), (0, .195, 1.1)], .034, "metal", sides=12, smooth_curve=False)
    lathe("rearaxle", [(0, -.11), (.080, -.10), (.100, 0), (.080, .10), (0, .11)], (0, .30, 1.30), "metal", axis="z", segments=20)
    tube("exhaust", [(.20, .180, -.7), (.22, .178, .3), (.32, .22, 1.1), (.40, .28, 1.6)], .032, "rust", sides=10)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.35, dash_z=-.32, dash_y=.925, seat_z=.30, floor_y=FLOOR_Y, half_width=.66, back_z=1.04)
    road.steering_wheel((-.35, .898, -.155), -.32)
    road.mirror_inside(1.268, -.045)
    build_front("frontBumper_stock")
    build_tail("rearBumper_stock")
    build_wing("spoiler_stock")
    build_flaps()
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .216, .160), (REAR["r"], REAR["w"], .216, .150))
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/rallyDecals.json"))
    c.export_car("rally", out)


if __name__ == "__main__":
    c.main(build, export, "rally", wheels={"F": FRONT, "R": REAR})
