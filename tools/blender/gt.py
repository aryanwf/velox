"""The GT: engine in front, cabin set far back, one line from the roof to the tail. An original design.
blender --background --factory-startup --python tools/blender/gt.py -- [--views chase,front34] [--export]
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
# Keep in step with PLAYER_SPECS.gt in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.42, x=.83, r=.345, w=.265)
REAR = dict(z=1.28, x=.815, r=.355, w=.305)
ARCHES = ((.355, FRONT["z"], .383), (.365, REAR["z"], .393))
FLOOR_Y = .17
CHROME = "mirror"


# ---------- body ----------

SHELL = Shell(
    [-2.16, -2.04, -1.80, -1.42, -1.02, -.70, -.10, .52, .84, 1.06, 1.28, 1.62, 1.98, 2.18],
    [
        ([0] * 14,
         [.640, .690, .755, .820, .862, .882, .888, .895, .905, .915, .922, .925, .915, .900]),
        ([.26, .27, .28, .29, .29, .29, .29, .29, .29, .29, .29, .28, .28, .27],
         [.639, .689, .756, .823, .864, .880, .886, .893, .903, .913, .920, .922, .912, .898]),
        ([.54, .58, .62, .645, .65, .655, .655, .655, .655, .65, .64, .62, .60, .585],
         [.630, .680, .743, .804, .842, .858, .862, .868, .880, .892, .902, .905, .896, .882]),
        ([.68, .74, .79, .815, .805, .785, .775, .785, .81, .83, .835, .815, .775, .745],
         [.616, .682, .768, .842, .852, .842, .838, .848, .880, .910, .920, .908, .880, .862]),
        ([.76, .835, .885, .910, .900, .880, .868, .880, .912, .932, .938, .915, .865, .825],
         [.585, .640, .715, .777, .786, .780, .778, .790, .822, .849, .858, .846, .822, .806]),
        ([.80, .875, .925, .948, .930, .908, .896, .908, .940, .958, .963, .942, .892, .852],
         [.520, .560, .615, .655, .665, .665, .668, .680, .705, .728, .738, .738, .730, .722]),
        ([.81, .880, .925, .945, .918, .888, .874, .888, .925, .948, .953, .935, .892, .858],
         [.420, .420, .430, .440, .430, .420, .420, .425, .440, .455, .470, .490, .520, .540]),
        ([.80, .865, .905, .920, .895, .868, .858, .868, .900, .920, .925, .908, .868, .838],
         [.300, .290, .280, .275, .265, .260, .260, .260, .265, .275, .285, .310, .350, .370]),
        ([.76, .825, .870, .885, .862, .842, .834, .842, .868, .885, .888, .868, .822, .795],
         [.190, .175, .160, .150, .145, .140, .140, .140, .145, .150, .165, .190, .230, .250]),
    ],
    {0: .26, 1: .18, 2: .06, 12: -.05, 13: -.13})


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
    return "door" if i <= 6 else "quarter"


def build_body():
    panels, whole = cage(
        SHELL.rows(), body_ids,
        crease_cols={1: .25, 2: .35, 3: .25, 4: 0, 5: .45, 6: 0, 7: .6, 8: 1}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .70 and -.72 < -f.calc_center_median().y < 1.62], context="FACES")
    road.cut_arches(whole, ARCHES, flare=.012)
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
        road.cut_arches(bm, ARCHES, flare=.012)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0008, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0008, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r - .003, .50, .92)
    return solid


# ---------- cabin ----------

ROOF = [(-.66, .880), (-.58, .900), (.06, 1.218), (.16, 1.242), (.42, 1.262), (.72, 1.247), (.94, 1.208), (1.62, .955), (1.82, .902)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.665, .655, .545, .537, .532, .530, .532, .560, .585]
    x3 = [.752, .750, .744, .744, .746, .756, .766, .748, .722]
    base = [.842, .840, .838, .838, .850, .874, .896, .899, .866]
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
            panel(name, bm, "primary", gap=.0008, thick=.026)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.002, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .006
            c.new_object(name, bm, "glass", part="glass")

    for side in (-1, 1):
        # One bright line round the side windows.
        strip(f"windowline{side}", [(side * (x + .009), y + .004, z) for x, y, z in ((.750, .842, -.44), (.746, .840, -.05), (.746, .846, .34), (.752, .864, .60), (.757, .876, .71))], (0, 1, 0), .009, CHROME, depth=.007, depth_dir=(side, 0, 0))
        strip(f"gutter{side}", [(side * (x2[i] + .004), ROOF[i][1] - drop[i] + .002, ROOF[i][0] + (.07 if i < 4 else 0)) for i in (2, 3, 4, 5, 6)], (0, 1, 0), .008, "trim", depth=.006, depth_dir=(side, 0, 0))
    for x0, x1 in ((-.48, -.02), (.04, .50)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-.56 + .11 * t) + .010 - .012 * abs(x0 + (x1 - x0) * t), -.56 + .11 * t + .11 * ((x0 + (x1 - x0) * t) / .62) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .0045, "rubber", sides=6)
    strip("scuttle", [(x, .887 - .026 * (x / .6) ** 2, -.655 + .10 * (x / .62) ** 2) for x in (-.58, -.40, -.2, 0, .2, .40, .58)], (0, .2, 1), .050, "rubber", depth=.004, depth_dir=(0, 1, 0))
    box("fin", (.030, .034, .120), (0, roof_y(.80) + .010, .80), "trim", rot=(.12, 0, 0), edge=.006, segments=3, taper=(.25, .45))
    box("shelf", (1.20, .02, .60), (0, .870, 1.30), "interior", edge=.004)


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
    rows = ((.640, 0), (.626, .016), (.556, .050), (.505, .080), (.478, .098), (.290, .104), (.262, .100), (.205, .088), (.160, .030))
    grid = face(-1, rows, (0, .30, .55, .74, .93, 1), .800, .478)
    # The openings lean: narrower at the foot, wider at the brow.
    for i, j, dx in ((4, 2, .020), (5, 2, -.045), (4, 3, -.015), (5, 3, .040), (4, 4, .010), (5, 4, -.022)):
        x, y, z = grid[i][j]
        grid[i][j] = (x + dx, y, z)

    def ids(i, j):
        if i == 1 and 2 <= j <= 3:
            return "lens"
        if i == 4 and (j <= 1 or j == 3):
            return None  # mouth and side intakes
        return "lip" if i >= 7 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .5, 2: .7, 3: .2, 4: .85, 5: .85, 7: .8}, crease_cols={2: lambda i: .6 if i < 3 else .35, 3: .35, 4: lambda i: .7 if i < 3 else .4}, level=2)
    # A clear lens, flush with the metal around it.
    lens = panels["lens"]
    c.flip_to(lens, (0, 0, -1))
    bmesh.ops.inset_region(lens, faces=lens.faces[:], thickness=.0015, use_boundary=True)
    c.new_object("lens", lens, CHROME, part="glass")
    for key, zone in (("shell", "primary"), ("lip", "trim")):
        c.flip_to(panels[key], (0, 0, -1))
        panel("nose" + key, panels[key], zone, part, gap=.0006, thick=.045, edge=.003)
    nose = lambda x: SHELL.end_z(-1, x)  # noqa: E731
    # The mouth: a dark mesh behind five fine bright bars.
    box("mouthbed", (1.02, .22, .02), (0, .384, nose(0) + .040), "rubber", part, edge=0)
    for k in range(5):
        strip(f"mouthbar{k}", [(x, .318 + k * .033, nose(x) - .060 + .010 * abs(k - 2)) for x in (-.43, -.28, -.14, 0, .14, .28, .43)], (0, 1, 0), .0055, CHROME, part, depth=.026, depth_dir=(0, 0, 1))
    for k in range(31):
        x = -.42 + k * .028
        box(f"mesh{k}", (.003, .18, .008), (x, .384, nose(x) - .020), "metal", part, edge=0)
    lathe("badge", [(.030, 0), (.030, -.006), (.022, -.010), (.020, -.005), (0, -.005)], (0, .578, nose(0) - .038), CHROME, part, axis="z", segments=32, rot=(.35, 0, 0))
    for side in (-1, 1):
        # Slim lamps: a lit blade above three small lenses, sunk into black.
        def at(x):
            keep, top = .478, .640
            low, high = (keep + (y - keep) * (SHELL.end_height(-1, x) - keep) / (top - keep) for y in (.556, .626))
            return low, high, nose(x)
        spots = [.455 + k * .0265 for k in range(7)]
        strip(f"lampbed{side}", [(side * x, sum(at(x)[:2]) / 2, at(x)[2] + .032) for x in spots], (0, 1, 0), .085, CHROME, depth=.010, depth_dir=(0, 0, 1))
        strip(f"housing{side}", [(side * x, at(x)[0] + .004, at(x)[2] - .004) for x in spots], (0, 1, 0), .006, "steel", depth=.034, depth_dir=(0, 0, 1))
        strip(f"blade{side}", [(side * x, at(x)[1] - .012, at(x)[2] - .002) for x in spots], (0, 1, 0), .010, "head", depth=.024, depth_dir=(0, 0, 1))
        for k, x in enumerate((.500, .553, .606)):
            low, high, z = at(x)
            r = .0185
            lathe(f"lens{side}{k}", [(r + .004, .024), (r + .004, -.002), (r, -.004)], (side * x, low + .026, z + .008), CHROME, axis="z", segments=24)
            lathe(f"lensglass{side}{k}", [(r, .002), (r * .7, -.004), (0, -.007)], (side * x, low + .026, z + .008), "head", axis="z", segments=20)
        strip(f"blinker{side}", [(side * x, at(x)[0] + .020, at(x)[2] + .010) for x in (.650, .685, .715)], (0, 1, 0), .012, "amber", depth=.014, depth_dir=(0, 0, 1))
        for k in range(3):
            strip(f"intakefin{side}{k}", [(side * x, .335 + k * .040, nose(x) - .055) for x in (.60, .66, .74)], (0, 1, 0), .006, "trim", part, depth=.040, depth_dir=(0, 0, 1))
        box(f"intakebed{side}", (.20, .22, .02), (side * .665, .384, nose(.665) + .025), "rubber", part, rot=(0, side * -.34, 0), edge=0)
    # Splitter blade under the lip.
    rows = [[(x, y, SHELL.end_z(-1, x) + dz * (1 - .5 * (x / .8) ** 2)) for x in (0, .25, .50, .68, .775)] for y, dz in ((.158, -.090), (.152, -.112), (.144, -.108), (.140, .06))]
    panels, _ = cage(rows, lambda i, j: "blade", crease_rows={1: .7, 2: .7}, level=2)
    c.flip_to(panels["blade"], (0, 0, -1))
    panel("splitter", panels["blade"], "trim", part, gap=0, thick=.008, edge=.002)


def build_tail(part):
    rows = ((.900, 0), (.888, .012), (.775, .030), (.690, .044), (.662, .072), (.560, .088), (.420, .084), (.385, .070), (.250, .045), (.222, .0))
    grid = face(1, rows, (0, .28, .54, .76, .95, 1), .850, .640)

    def ids(i, j):
        if i == 2 and j <= 3:
            return None  # one opening for the lights, from side to side
        if i >= 7:
            return "lower"
        return "lid" if i <= 1 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .5, 2: .85, 3: .85, 4: .4, 6: .3, 7: .85}, crease_cols={4: .8}, level=2)
    for key, zone, where in (("lid", "primary", "body"), ("shell", "primary", part), ("lower", "trim", part)):
        c.flip_to(panels[key], (0, 0, 1))
        panel("tail" + key, panels[key], zone, where, gap=.0010, thick=.045, edge=.003)

    def spot(x, y):
        keep, top = .640, .900
        return keep + (y - keep) * (SHELL.end_height(1, x) - keep) / (top - keep), SHELL.end_z(1, x)
    wide = [k * .80 / 12 for k in range(-12, 13)]
    strip("lightbed", [(x, spot(x, .732)[0], spot(x, .732)[1] - .010) for x in wide], (0, 1, 0), .125, "rubber", depth=.010, depth_dir=(0, 0, 1))
    strip("lightbar", [(x, spot(x, .745)[0], spot(x, .745)[1] + .004) for x in wide], (0, 1, 0), .013, "tail", depth=.022, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        ends = [side * (.50 + k * .048) for k in range(7)]
        strip(f"lightlow{side}", [(x, spot(x, .712)[0], spot(x, .712)[1] + .004) for x in ends], (0, 1, 0), .013, "tail", depth=.022, depth_dir=(0, 0, 1))
        strip(f"lightamber{side}", [(x, spot(x, .7285)[0], spot(x, .7285)[1] + .002) for x in ends[1:6]], (0, 1, 0), .008, "amber", depth=.016, depth_dir=(0, 0, 1))
        box(f"white{side}", (.075, .012, .014), (side * .42, spot(.42, .712)[0], spot(.42, .712)[1] + .012), "reverse", edge=.003, segments=1)
        for k, x in enumerate((.50, .61)):
            road.tailpipe(f"pipe{side}{k}", side * x, .305, SHELL.end_z(1, x) + .072, .043, part, zone=CHROME)
        for k in range(3):
            box(f"diffuser{side}{k}", (.007, .100, .26), (side * (.07 + k * .13), .255, 2.08), "trim", part, edge=.002, segments=1, taper=(1, .7))
        box(f"reflector{side}", (.130, .014, .008), (side * .62, .452, SHELL.end_z(1, .62) + .066), "tail", part, rot=(0, side * .19, 0), edge=.003)
    box("numberboard", (.340, .115, .006), (0, .500, SHELL.end_z(1, 0) + .090), "plate", part, edge=.002)
    lathe("rearbadge", [(.026, 0), (.026, .006), (.019, .010), (.017, .005), (0, .005)], (0, .835, SHELL.end_z(1, 0) + .022), CHROME, axis="z", segments=32)


def build_deck_lip(part):
    """The deck turns up into a thin tail."""
    rows = []
    for x, h in ((0, .040), (.30, .040), (.52, .034), (.66, .018), (.72, .006)):
        y, z = SHELL.end_height(1, x) - .003, SHELL.end_z(1, x)
        rows.append([(x, y + .006, z - .250), (x, y + .008 + h * .25, z - .130), (x, y + h * .85, z - .030), (x, y + h, z + .012), (x, y + h * .85, z + .016), (x, y - .010, z - .006)])
    panels, _ = cage(rows, lambda i, j: "lip", crease_cols={3: .85, 4: .8, 0: 1, 5: 1}, level=2)
    c.flip_to(panels["lip"], (0, 1, 0))
    panel("decklip", panels["lip"], "primary", part, gap=0, thick=.010, edge=.002)


# ---------- hood, sides, underbody ----------

def build_details(solid):
    hood = solid["hood"]

    def on_hood(x, z):
        hit = c.surface_hit(hood, x, z)
        return hit[0].z if hit else SHELL.at(SHELL.cols[0][1], z)
    for side in (-1, 1):
        # Long narrow outlets in the hood, following its rib.
        for k in range(5):
            z = -1.34 + k * .070
            box(f"outlet{side}{k}", (.115, .005, .050), (side * (.43 + k * .006), on_hood(side * .43, z) + .002, z), "trim", "hood_stock", rot=(-.06, side * .10, side * .06), edge=.002, segments=1)
        box(f"outletbed{side}", (.135, .003, .36), (side * .442, on_hood(side * .44, -1.20) + .0005, -1.200), "rubber", "hood_stock", rot=(-.12, side * .09, side * .06), edge=0)
        # Slim mirror on a thin arm.
        at = (side * .945, .945, -.360)
        rows = [[(at[0] + side * dx * s, at[1] + dy * s, at[2] + dz) for dx, dy in ((-.095, .004), (-.075, .040), (0, .050), (.080, .036), (.095, 0), (.075, -.034), (0, -.040), (-.075, -.030), (-.095, .004))] for dz, s in ((-.110, .22), (-.085, .66), (-.025, 1), (.035, 1.02), (.045, .95))]
        panels, _ = cage(rows, lambda i, j: "cap", level=2, crease_rows={3: .5, 4: 1}, mirror=False)
        bm = panels["cap"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"mirror{side}", bm, "primary")
        box(f"mirrorface{side}", (.155, .070, .004), (at[0], at[1] + .003, at[2] + .047), CHROME, rot=(0, side * -.10, 0), edge=.001, segments=1)
        tube(f"mirrorarm{side}", [(side * .770, .850, -.335), (side * .810, .890, -.340), (side * .875, .925, -.352)], .011, "trim", sides=10)
        # Flush handle: a bright blade in a shallow slot.
        y, z = .742, .30
        hit = c.surface_hit(solid["door_L" if side < 0 else "door_R"], 0, z, down=(-side, 0, 0), start=(side * 1.4, y, 0))
        x = abs(hit[0].x) if hit else SHELL.side_x(y, z)
        box(f"handlebed{side}", (.004, .026, .190), (side * (x + .0005), y, z), "rubber", rot=(0, 0, side * .30), edge=.001, segments=1)
        box(f"handle{side}", (.006, .016, .180), (side * (x + .003), y + .001, z), CHROME, rot=(0, 0, side * .30), edge=.002, segments=2)
        # Outlet behind the front wheel.
        hit = c.surface_hit(solid["fender_L" if side < 0 else "fender_R"], 0, -.90, down=(-side, 0, 0), start=(side * 1.4, .600, 0))
        x = abs(hit[0].x) if hit else SHELL.side_x(.60, -.90)
        for k in range(3):
            box(f"gill{side}{k}", (.012, .120 - k * .014, .018), (side * (x + .0005), .590, -.945 + k * .036), "rubber", rot=(.25, 0, side * .08), edge=.004)
        # Sill blade.
        rows = [[(side * (SHELL.side_x(.26, z) + a), y, z) for a, y in ((-.030, .200), (.004, .186), (.030, .160), (.026, .140), (-.10, .128))] for z in (-.98, -.5, 0, .5, .86)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .6, 2: .7, 3: .85}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .52, .78), (side * .485, .44, a["z"]), "rubber", edge=0)
        tube(f"exhaust{side}", [(side * .20, .170, -.6), (side * .22, .165, .4), (side * .40, .22, 1.3), (side * .53, .29, 1.85)], .030, "metal", sides=10)
    box("floor", (1.44, .03, 1.90), (0, .135, .02), "trim", edge=.008)
    box("floorF", (.96, .24, 1.20), (0, .32, -1.42), "rubber", edge=.02)
    box("floorR", (.96, .24, 1.10), (0, .36, 1.42), "rubber", edge=.02)
    tube("propshaft", [(0, .155, -.8), (0, .165, 1.1)], .034, "metal", sides=12, smooth_curve=False)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.36, dash_z=-.16, dash_y=.850, seat_z=.42, floor_y=FLOOR_Y, half_width=.67, back_z=1.04)
    road.steering_wheel((-.36, .824, .005), -.32)
    # The game moves this one forward to the windscreen: src/vehicles/insideMirror.ts.
    road.mirror_inside(1.148, .095)
    build_front("frontBumper_stock")
    build_tail("rearBumper_stock")
    build_deck_lip("spoiler_stock")
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .238, .182), (REAR["r"], REAR["w"], .238, .175), stock="fine")
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/gtDecals.json"))
    c.export_car("gt", out)


if __name__ == "__main__":
    c.main(build, export, "gt", wheels={"F": FRONT, "R": REAR})
