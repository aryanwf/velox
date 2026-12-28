"""The hypercar: engine in the middle, a cabin shaped like a drop that ends in a spine, tall wings over the wheels. An original design.
blender --background --factory-startup --python tools/blender/hyper.py -- [--views chase,front34] [--export]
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
from shell import Shell  # noqa: E402

TAU = math.tau
# Keep in step with PLAYER_SPECS.hyper in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.44, x=.865, r=.345, w=.265)
REAR = dict(z=1.31, x=.835, r=.36, w=.345)
ARCHES = ((.355, FRONT["z"], .381), (.370, REAR["z"], .397))
FLOOR_Y = .12
CHROME = "mirror"


# ---------- body ----------

SHELL = Shell(
    [-2.20, -2.08, -1.84, -1.44, -1.04, -.86, -.36, .22, .70, .98, 1.31, 1.66, 2.00, 2.20],
    [
        ([0] * 14,
         [.500, .560, .635, .705, .745, .755, .765, .775, .790, .805, .820, .835, .845, .835]),
        ([.25, .26, .27, .28, .28, .28, .28, .28, .27, .25, .22, .20, .20, .20],
         [.498, .557, .630, .698, .738, .748, .757, .767, .783, .802, .820, .834, .843, .832]),
        ([.52, .56, .60, .630, .640, .645, .645, .640, .600, .540, .465, .430, .420, .420],
         [.490, .548, .618, .684, .722, .732, .740, .750, .775, .804, .826, .836, .838, .826]),
        ([.68, .75, .800, .812, .808, .800, .775, .775, .815, .845, .855, .830, .785, .750],
         [.478, .562, .700, .822, .806, .756, .728, .742, .800, .864, .898, .884, .852, .826]),
        ([.78, .865, .930, .960, .935, .905, .870, .872, .930, .968, .982, .955, .900, .860],
         [.452, .525, .636, .737, .726, .700, .680, .692, .745, .804, .836, .823, .797, .776]),
        ([.82, .905, .965, .990, .960, .925, .885, .890, .955, .995, 1.008, .985, .930, .890],
         [.400, .450, .540, .615, .610, .595, .585, .595, .630, .675, .705, .705, .695, .685]),
        ([.83, .905, .955, .975, .935, .890, .845, .850, .925, .975, .990, .970, .925, .890],
         [.320, .335, .360, .385, .385, .380, .380, .385, .400, .420, .440, .470, .500, .510]),
        ([.82, .890, .930, .945, .900, .855, .820, .822, .888, .935, .950, .935, .895, .865],
         [.220, .220, .220, .220, .215, .210, .210, .210, .215, .225, .240, .280, .330, .350]),
        ([.77, .840, .885, .900, .865, .830, .800, .800, .860, .900, .910, .885, .840, .810],
         [.120, .115, .110, .105, .100, .100, .100, .100, .105, .110, .130, .170, .220, .240]),
    ],
    {0: .34, 1: .24, 2: .08, 12: -.05, 13: -.15})


def body_ids(i, j):
    if 5 <= i <= 10 and j <= 1:
        return None  # cabin and engine
    if j <= 1:
        return "hood" if i <= 4 else "deck"
    if i == 7 and j in (5, 6):
        return None  # side intake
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
        crease_cols={2: .55, 3: .15, 4: 0, 5: lambda i: .75 if 4 <= i <= 8 else .35, 6: .1, 7: .7, 8: 1}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .66 and -.88 < -f.calc_center_median().y < 1.60], context="FACES")
    road.cut_arches(whole, ARCHES, flare=.010, inner=.80)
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
        if name in ("hood", "deck"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.0025)
            continue
        road.cut_arches(bm, ARCHES, flare=.010, inner=.80)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0008, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0008, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r - (.008 if z < 0 else .003), .720 if z < 0 else .50, .895 if z < 0 else .95)
    return solid


# ---------- cabin ----------

ROOF = [(-.92, .752), (-.84, .775), (-.12, 1.052), (0, 1.084), (.26, 1.112), (.54, 1.102), (.80, 1.066), (1.72, .888), (1.96, .836)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.610, .600, .478, .466, .456, .450, .436, .270, .200]
    x3 = [.715, .712, .700, .694, .686, .676, .655, .480, .420]
    base = [.728, .726, .718, .718, .728, .750, .775, .826, .812]
    drop = [.012, .016, .034, .038, .040, .040, .038, .022, .008]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .26 if i < 2 else .13 if i < 4 else .04 if i == 4 else 0
        x1 = x2[i] - .050
        rows.append([(0, y, z), (x1 * .55, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .5, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], base[i] + .012, z + wrap), (x3[i] + .014, base[i] - .022, z + wrap)])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 6 and j <= 1:
            return "enginecover"
        if j == 3 and i in (1, 2, 3):
            return "doorglass"
        if j == 3 and i == 4:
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
            panel(name, bm, "trim" if name == "roof" else "primary", gap=.0008, thick=.026)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.002, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .006
            c.new_object(name, bm, "glass", part="glass")

    # The spine: a fin that grows out of the roof and runs to the tail.
    line = [(-.02, .006, .05), (.30, .014, .045), (.70, .026, .036), (1.10, .048, .026), (1.50, .080, .018), (1.86, .112, .012), (2.10, .118, .009)]
    rows = []
    for z, h, w in line:
        y = roof_y(z) if z < 1.9 else .836
        rows.append([(0, y + h, z), (w * .5, y + h * .96, z), (w, y + h * .25, z), (w * 1.9, y - .012, z)])
    panels, _ = cage(rows, lambda i, j: "spine", crease_cols={1: .4}, level=2)
    c.flip_to(panels["spine"], (0, 1, 0))
    panel("spine", panels["spine"], "trim", gap=0, thick=.006, edge=.002)
    # Slats beside the spine, over the glass of the engine cover.
    slope = math.atan2(roof_y(.90) - roof_y(1.60), .70)
    for side in (-1, 1):
        for k in range(6):
            z = 1.00 + k * .115
            w = .300 - .180 * (z - .80)
            box(f"slat{side}{k}", (w, .007, .060), (side * (.055 + w / 2), roof_y(z) + .008, z), "trim", rot=(-slope - .10, 0, side * .03), edge=.003, segments=1)
        # Intake on the shoulder of the roof, feeding the engine.
        rows = [[(side * (.375 + dx * s_), 1.052 + dy * s_ - .10 * (z - .56), z) for dx, dy in ((-.080, -.030), (-.060, .026), (0, .040), (.070, .012), (.095, -.040))] for z, s_ in ((.56, 1), (.62, 1.04), (.86, .85), (1.16, .30))]
        panels, _ = cage(rows, lambda i, j: "scoop", crease_rows={0: 1}, level=2, mirror=False)
        c.flip_to(panels["scoop"], (0, 1, 0))
        panel(f"roofscoop{side}", panels["scoop"], "trim", gap=0, thick=.008, edge=.002)
        box(f"scoopbed{side}", (.13, .050, .006), (side * .378, 1.046, .600), "rubber", edge=0)
        strip(f"gutter{side}", [(side * (x2[i] + .004), ROOF[i][1] - drop[i] + .002, ROOF[i][0] + (.13 if i < 4 else .04 if i == 4 else 0)) for i in (2, 3, 4, 5, 6)], (0, 1, 0), .008, "trim", depth=.006, depth_dir=(side, 0, 0))
    pts = [(x, roof_y(-.80) + .012 - .030 * abs(x), -.80 + .24 * (x / .60) ** 2) for x in (-.40, -.2, 0, .2, .34)]
    tube("wiper", pts, .005, "rubber", sides=6)
    # Not rubber: rain folds rubber at the foot of the windscreen away with the parked wiper, and half a strip turns into slivers.
    strip("scuttle", [(x, .756 - .030 * (x / .6) ** 2, -.905 + .24 * (x / .62) ** 2) for x in (-.58, -.40, -.2, 0, .2, .40, .58)], (0, .2, 1), .045, "interior", depth=.004, depth_dir=(0, 1, 0))
    # Closes the gap between the hood and the firewall, which the driver looks into over the dash.
    rows = [[(x, .742 - .026 * (x / .66) ** 2, -.872), (x, .64, -.925), (x, .49, -1.005)] for x in (-.75, -.66, -.44, -.22, 0, .22, .44, .66, .75)]
    panels, _ = cage(rows, lambda i, j: "cowl", level=1, mirror=False)
    c.flip_to(panels["cowl"], (0, .5, 1))
    panel("cowl", panels["cowl"], "interior", gap=0, thick=.004)
    # The engine under the cover: plenum, runners, two red cam covers.
    box("bay", (.96, .02, 1.10), (0, .60, 1.50), "rubber", edge=0)
    box("block", (.40, .14, .62), (0, .68, 1.32), "metal", edge=.02)
    box("plenum", (.17, .060, .56), (0, .800, 1.30), "steel", edge=.024, segments=4)
    for side in (-1, 1):
        box(f"camcover{side}", (.120, .060, .60), (side * .205, .752, 1.32), "caliper", rot=(0, 0, side * -.40), edge=.018, segments=3)
        for k in range(5):
            tube(f"runner{side}{k}", [(side * .06, .800, 1.08 + k * .11), (side * .12, .812, 1.08 + k * .11), (side * .18, .775, 1.08 + k * .11)], .017, "steel", sides=8)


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
    rows = ((.500, 0), (.490, .012), (.452, .030), (.412, .052), (.392, .070), (.235, .096), (.212, .094), (.150, .080), (.105, .020))
    grid = face(-1, rows, (0, .26, .46, .65, .95, 1), .820, .392)

    def ids(i, j):
        if i in (1, 2) and j == 3:
            return "lens"
        if i == 4 and 1 <= j <= 3:
            return None  # intakes
        return "lip" if i >= 6 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .5, 3: .5, 4: .85, 5: .85, 6: .8}, crease_cols={1: .8, 2: .3, 3: .7, 4: .7}, level=2)
    # A clear lens, flush with the metal around it.
    lens = panels["lens"]
    c.flip_to(lens, (0, 0, -1))
    bmesh.ops.inset_region(lens, faces=lens.faces[:], thickness=.0015, use_boundary=True)
    c.new_object("lens", lens, CHROME, part="glass")
    for key, zone in (("shell", "primary"), ("lip", "trim")):
        c.flip_to(panels[key], (0, 0, -1))
        panel("nose" + key, panels[key], zone, part, gap=.0006, thick=.045, edge=.003)
    nose = lambda x: SHELL.end_z(-1, x)  # noqa: E731
    lathe("badge", [(.026, 0), (.026, -.006), (.019, -.010), (.017, -.005), (0, -.005)], (0, .450, nose(0) - .034), CHROME, part, axis="z", segments=32, rot=(.45, 0, 0))
    for side in (-1, 1):
        def at(x, t):
            low, high = (.392 + (y - .392) * (SHELL.end_height(-1, x) - .392) / .108 for y in (.412, .490))
            return low + (high - low) * t, nose(x)
        spots = [.545 + k * .044 for k in range(6)]
        strip(f"lampbed{side}", [(side * x, at(x, .5)[0], at(x, .5)[1] + .022) for x in spots], (0, 1, 0), .085, CHROME, depth=.010, depth_dir=(0, 0, 1))
        # Four stacked slits, each a little shorter than the one above.
        for k in range(3):
            strip(f"slit{side}{k}", [(side * x, at(x, .80 - k * .27)[0], at(x, .5)[1] + .000 + k * .003) for x in spots[k // 2:6 - k]], (0, 1, 0), .0075, "head", depth=.018, depth_dir=(0, 0, 1))
        strip(f"intakebed{side}", [(side * x, .312, nose(x) + .040) for x in (.20, .35, .50, .65, .76)], (0, 1, 0), .19, "rubber", part, depth=.010, depth_dir=(0, 0, 1))
        for x in (.32, .46, .60):
            box(f"vane{side}{x}", (.008, .150, .075), (side * x, .314, nose(x) - .030), "trim", part, rot=(0, side * -.25, 0), edge=.002, segments=1)
        strip(f"intakebar{side}", [(side * x, .318, nose(x) - .062) for x in (.225, .35, .48, .60, .72)], (0, 1, 0), .010, "accent", part, depth=.030, depth_dir=(0, 0, 1))
        # Small fins on the corners.
        for k in range(2):
            prism(f"dive{side}{k}", [(0, 0), (side * .075, .006), (side * .080, .012), (0, .008)], .20, (side * .845, .235 + k * .085, -1.985 + k * .03), "trim", part, rot=(-.22, side * -.32, 0), edge=.002)
    rows = [[(x, y, SHELL.end_z(-1, x) + dz * (1 - .5 * (x / .82) ** 2)) for x in (0, .25, .50, .70, .815)] for y, dz in ((.108, -.095), (.102, -.135), (.092, -.130), (.088, .10))]
    panels, _ = cage(rows, lambda i, j: "blade", crease_rows={1: .7, 2: .7}, level=2)
    c.flip_to(panels["blade"], (0, 0, -1))
    panel("splitter", panels["blade"], "trim", part, gap=0, thick=.008, edge=.002)


def build_tail(part):
    rows = ((.835, 0), (.822, .012), (.748, .028), (.692, .042), (.668, .060), (.552, .060), (.536, .046), (.372, .036), (.356, .050), (.236, .0))
    grid = face(1, rows, (0, .25, .50, .76, .95, 1), .885, .640)

    def ids(i, j):
        if i == 2 and j <= 3:
            return None  # light line
        if i == 6 and j <= 3:
            return None  # open grille
        if i >= 8:
            return "lower"
        return "lid" if i <= 1 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .6, 2: .85, 3: .85, 4: .6, 5: .7, 6: .85, 7: .85, 8: .8}, crease_cols={4: .8}, level=2)
    for key, zone, where in (("lid", "primary", "body"), ("shell", "primary", part), ("lower", "trim", part)):
        c.flip_to(panels[key], (0, 0, 1))
        panel("tail" + key, panels[key], zone, where, gap=.0010, thick=.045, edge=.003)

    def spot(x, y):
        return .640 + (y - .640) * (SHELL.end_height(1, x) - .640) / .195, SHELL.end_z(1, x)
    wide = [k * .80 / 12 for k in range(-12, 13)]
    strip("lightbed", [(x, spot(x, .720)[0], spot(x, .720)[1] - .012) for x in wide], (0, 1, 0), .095, "rubber", depth=.010, depth_dir=(0, 0, 1))
    strip("grillebed", [(x, .455, SHELL.end_z(1, x) - .050) for x in wide], (0, 1, 0), .20, "rubber", part, depth=.010, depth_dir=(0, 0, 1))
    for k in range(9):
        strip(f"mesh{k}", [(x, .388 + k * .0175, SHELL.end_z(1, x) + .006) for x in wide], (0, 1, 0), .004, "metal", part, depth=.010, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        # The line breaks up into blocks towards the middle.
        ends = [side * (.42 + k * .066) for k in range(7)]
        strip(f"light{side}", [(x, spot(x, .730)[0], spot(x, .730)[1] + .002) for x in ends], (0, 1, 0), .015, "tail", depth=.024, depth_dir=(0, 0, 1))
        strip(f"lightlow{side}", [(x, spot(x, .704)[0], spot(x, .704)[1] + .002) for x in ends[2:]], (0, 1, 0), .009, "tail", depth=.022, depth_dir=(0, 0, 1))
        for k in range(5):
            x = side * (.375 - k * .055)
            box(f"block{side}{k}", (.034 - k * .003, .015, .022), (x, spot(x, .730)[0], spot(x, .730)[1] + .013), "tail", edge=.002, segments=1)
        box(f"amber{side}", (.130, .008, .016), (side * .52, spot(.52, .704)[0], spot(.52, .704)[1] + .010), "amber", rot=(0, side * .18, 0), edge=.002, segments=1)
        box(f"white{side}", (.060, .012, .012), (side * .30, .510, SHELL.end_z(1, .30) + .020), "reverse", part, edge=.003, segments=1)
        # Exhausts: two large pipes side by side in the middle, in a shared frame.
        road.tailpipe(f"pipe{side}", side * .072, .455, SHELL.end_z(1, 0) + .075, .062, part)
        for k in range(4):
            x = side * (.10 + k * .155)
            prism(f"diffuser{side}{k}", [(-.004, 0), (.004, 0), (.003, .20), (-.003, .20)], .42 - k * .05, (x, .150 + k * .008, SHELL.end_z(1, x) - .36 + k * .04), "trim", part, edge=.002)
    prism("pipeframe", [(-.165, -.080), (.165, -.080), (.180, 0), (.165, .080), (-.165, .080), (-.180, 0)], .030, (0, .455, SHELL.end_z(1, 0) - .008), "trim", part, edge=.006)
    box("numberboard", (.300, .090, .006), (0, .610, SHELL.end_z(1, 0) + .066), "plate", part, edge=.002)
    # Floor that rises into the diffuser.
    rows = [[(x, y, z) for x in (0, .30, .60, .74)] for y, z in ((.110, 1.62), (.150, 1.86), (.230, 2.16))]
    panels, _ = cage(rows, lambda i, j: "ramp", level=1)
    c.flip_to(panels["ramp"], (0, -1, .3))
    panel("ramp", panels["ramp"], "trim", part, gap=0, thick=.008)


def build_wing(part):
    """A wide wing on two thin stays, close above the tail."""
    section = ((-.010, -.150), (.003, -.156), (.018, -.095), (.024, -.01), (.026, .075), (.020, .128), (.012, .128), (.006, .03), (-.004, -.07), (-.010, -.150))
    rows = []
    for k in range(7):
        t = k / 6
        x = .80 * t
        rows.append([(x, .995 + dy * (1 - .25 * t) - .030 * t ** 3, 2.075 + dz * (1 - .22 * t) + .020 * (1 - t)) for dy, dz in section])
    panels, _ = cage(rows, lambda i, j: "wing", crease_cols={0: 1, 5: .95, 6: .95, 9: 1}, level=2)
    bm = panels["wing"]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("wing", bm, "trim", part)
    for side in (-1, 1):
        prism(f"end{side}", [(-.004, -.075), (.004, -.075), (.004, .030), (-.004, .030)], .24, (side * .803, .965, 1.965), "primary", part, edge=.003)
        prism(f"stay{side}", [(-.007, 0), (.007, 0), (.006, .165), (-.006, .165)], .105, (side * .400, .826, 2.02), "trim", part, edge=.003)


# ---------- hood, sides, underbody ----------

def drape(name, target, side, across, along, lift, zone, part, lean=0.0, rise=0.0):
    """A thin patch laid on a panel, seen from above. `rise` lifts its rear edge, `lean` moves it outwards towards the rear."""
    bm = bmesh.new()
    nx, nz = 8, 4
    grid = []
    for i in range(nx + 1):
        line = []
        for k in range(nz + 1):
            z = along[0] + (along[1] - along[0]) * k / nz
            x = across[0] + (across[1] - across[0]) * i / nx + lean * (z - along[0])
            hit = c.surface_hit(target, side * x, z)
            line.append(bm.verts.new(hit[0] + hit[1] * (lift + rise * k / nz)) if hit else None)
        grid.append(line)
    for i in range(nx):
        for k in range(nz):
            quad = (grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1])
            if None not in quad:
                bm.faces.new(quad)
    c.flip_to(bm, (0, 1, 0))
    c.thicken(bm, .003)
    return c.new_object(name, bm, zone, part, 40)


def build_details(solid):
    hood = solid["hood"]

    def on_hood(x, z):
        hit = c.surface_hit(hood, x, z)
        return hit[0].z if hit else SHELL.at(SHELL.cols[0][1], z)

    def on_side(name, side, y, z):
        hit = c.surface_hit(solid[name + ("_L" if side < 0 else "_R")], 0, z, down=(-side, 0, 0), start=(side * 1.5, y, 0))
        return abs(hit[0].x) if hit else SHELL.side_x(y, z)
    for side in (-1, 1):
        # Large outlet in the hood behind the radiator, and slots on top of the front wing. All lie on the real surface.
        drape(f"outletbed{side}", hood, side, (.170, .470), (-1.65, -1.27), .0010, "rubber", "hood_stock", lean=.05)
        for k in range(5):
            z = -1.625 + k * .076
            drape(f"outlet{side}{k}", hood, side, (.180, .460), (z, z + .050), .0065, "trim", "hood_stock", lean=.05, rise=.010)
        fender = solid["fender_L" if side < 0 else "fender_R"]
        for k in range(5):
            z = -1.55 + k * .052
            drape(f"wingslot{side}{k}", fender, side, (.755, .860), (z, z + .022), .0010, "rubber", "body")
        # Mirror on a long blade. Higher or further back the driver's one is past the edge of the picture or behind the pillar.
        at = (side * .920, .782, -.700)
        rows = [[(at[0] + side * dx * s_, at[1] + dy * s_, at[2] + dz) for dx, dy in ((-.085, .004), (-.068, .034), (0, .042), (.072, .030), (.088, 0), (.068, -.028), (0, -.034), (-.068, -.026), (-.085, .004))] for dz, s_ in ((-.120, .20), (-.090, .64), (-.025, 1), (.035, 1.02), (.045, .95))]
        panels, _ = cage(rows, lambda i, j: "cap", level=2, crease_rows={3: .5, 4: 1}, mirror=False)
        bm = panels["cap"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"mirror{side}", bm, "trim")
        box(f"mirrorface{side}", (.140, .058, .004), (at[0], at[1] + .003, at[2] + .047), CHROME, rot=(0, side * -.10, 0), edge=.001, segments=1)
        strip(f"mirrorarm{side}", [(side * .720, .745, -.660), (side * .786, .765, -.668), (side * .870, .766, -.690)], (0, 0, 1), .045, "trim", depth=.010, depth_dir=(0, 1, 0))
        # Side intake: a dark duct with a blade standing in front of it.
        box(f"duct{side}", (.03, .42, .56), (side * .735, .410, .50), "rubber", rot=(0, side * .16, 0), edge=0)
        box(f"radiator{side}", (.012, .30, .36), (side * .775, .410, .52), "metal", rot=(0, side * .22, 0), edge=0)
        rows = [[(side * (x + dx), y, z + dz) for dx, dz in ((-.006, -.055), (.010, -.050), (.012, .030), (0, .065), (-.012, .030), (-.006, -.055))] for x, y, z in ((.886, .600, .235), (.905, .500, .270), (.878, .380, .300), (.835, .230, .330))]
        panels, _ = cage(rows, lambda i, j: "sail", crease_cols={0: 1, 3: .8}, level=2, mirror=False)
        bm = panels["sail"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"sail{side}", bm, "accent")
        # Door release, a lit dot in a slot.
        x = on_side("door", side, .640, .06)
        box(f"handlebed{side}", (.004, .018, .110), (side * (x + .0005), .640, .06), "rubber", rot=(0, 0, side * .12), edge=.001, segments=1)
        # Opening behind the front wheel.
        for k in range(3):
            y = .340 + k * .085
            x = on_side("fender", side, y, -.965)
            box(f"gill{side}{k}", (.014, .050, .120), (side * (x - .0045), y, -.970 + k * .014), "rubber", rot=(0, side * .22, side * .10), edge=.006)
        # Side blade.
        rows = [[(side * (SHELL.side_x(.20, z) + a), y, z) for a, y in ((-.040, .150), (.004, .138), (.052, .112), (.048, .098), (-.10, .088))] for z in (-1.02, -.5, 0, .5, .88)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .6, 2: .8, 3: .85}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        prism(f"sillfin{side}", [(-.004, 0), (.004, 0), (.003, .11), (-.003, .11)], .16, (side * .925, .104, .70), "trim", "sideSkirts_stock", edge=.002)
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .44 if a is FRONT else .52, .78), (side * .490, .38 if a is FRONT else .42, a["z"]), "rubber", edge=0)
    box("floor", (1.40, .03, 2.00), (0, .095, 0), "trim", edge=.008)
    box("floorF", (.96, .24, 1.15), (0, .30, -1.46), "rubber", edge=.02)
    box("floorR", (.96, .20, .95), (0, .30, 1.38), "rubber", edge=.02)
    lathe("gearbox", [(0, -.24), (.12, -.22), (.15, 0), (.10, .22), (0, .24)], (0, .36, 1.72), "metal", axis="z", segments=20)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.31, dash_z=-.46, dash_y=.725, seat_z=.08, floor_y=FLOOR_Y, half_width=.60, back_z=.70)
    road.steering_wheel((-.31, .700, -.295), -.30)
    road.mirror_inside(.961, -.2875, x=-.075, scale=.8, stem=False)
    build_front("frontBumper_stock")
    build_tail("rearBumper_stock")
    build_wing("spoiler_stock")
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .240, .188), (REAR["r"], REAR["w"], .250, .185), stock="star")
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/hyperDecals.json"))
    c.export_car("hyper", out)


if __name__ == "__main__":
    c.main(build, export, "hyper", wheels={"F": FRONT, "R": REAR})
