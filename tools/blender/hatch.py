"""The rally hatch: a boxy 1980s-style three-door with four driven wheels. An original design.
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
from carlib import G, box, cage, lathe, panel, prism, strip, tube  # noqa: E402

TAU = math.tau
# Keep in step with PLAYER_SPECS.hatch in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.22, x=.80, r=.32, w=.225)
REAR = dict(z=1.24, x=.80, r=.32, w=.225)
ARCHES = ((.335, FRONT["z"], .365), (.335, REAR["z"], .365))
FLOOR_Y = .25


# ---------- body: flat planes between hard edges ----------

Z = [-2.00, -1.92, -1.62, -1.22, -.90, -.68, -.10, .48, .90, 1.24, 1.62, 1.90, 1.98]
TOP = [.775, .800, .842, .880, .908, .928, .940, .944, .946, .946, .944, .940, .932]
#        x at the nose .. x in the middle .. x at the tail, and how far below TOP (or an absolute height)
COLUMNS = [
    (0, 0, 0, 0),
    (.30, .30, .30, -.002),
    (.555, .600, .600, -.006),
    (.640, .690, .690, -.014),
    (.690, .742, .740, -.030),
    (.715, .772, .765, -.070),
]
SIDE = [  # x nose, middle, tail; height nose, middle, tail
    (.728, .790, .782, .600, .620, .640),
    (.735, .796, .788, .420, .400, .440),
    (.715, .765, .760, .300, .205, .330),
]


def blend(a, b, d, z):
    """Nose, middle and tail values joined by soft ramps."""
    if z < -1.3:
        t = (z + 2.0) / .7
        t = min(1, max(0, t)) ** .6
        return a + (b - a) * t
    if z > 1.3:
        t = min(1, max(0, (z - 1.3) / .68)) ** 1.6
        return b + (d - b) * t
    return b


def body_rows():
    rows = []
    for i, z in enumerate(Z):
        row = [(blend(a, b, d, z), TOP[i] + drop, z) for a, b, d, drop in COLUMNS]
        row += [(blend(xa, xb, xd, z), blend(ya, yb, yd, z), z) for xa, xb, xd, ya, yb, yd in SIDE]
        # The nose is slightly bowed in plan, the corners tucked in.
        rows.append([(x, y, z + ({0: .10, 1: .06}.get(i, 0) - {12: .06, 11: .02}.get(i, 0)) * (x / .8) ** 2) for x, y, z in row])
    return rows


def body_ids(i, j):
    if 5 <= i <= 10 and j <= 1:
        return None  # cabin
    if i <= 4 and j <= 1:
        return "hood"
    if i <= 4:
        return "fender"
    if j <= 1:
        return "sill_rear"
    return "door" if i <= 6 else "quarter"


def build_body():
    panels, whole = cage(body_rows(), body_ids, crease_cols={2: .9, 3: .5, 4: .75, 5: .85, 6: .6, 7: .8, 8: 1}, crease_rows={1: .7, 11: .6}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .64 and -.70 < -f.calc_center_median().y < 1.92], context="FACES")
    road.cut_arches(whole, ARCHES, flare=0)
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
        if name in ("hood", "sill_rear"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.003)
            continue
        road.cut_arches(bm, ARCHES, flare=0)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0012, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0012, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r + .02, .50, .80)
            box_flare(side, y, z, r)
    return solid


def box_flare(side, y, z, r):
    """Bolted-on flare with a flat face and a hard outer edge."""
    profile = [(r - .004, side * .775), (r - .004, side * .905), (r + .010, side * .918), (r + .052, side * .916), (r + .070, side * .900), (r + .098, side * .790)]
    bm = road.lathe_x(None, profile, (0, y, z), None, segments=44, start=1.18, sweep=TAU - 2.36)
    for v in bm.verts:
        # Flattened towards the top, so it is a box and not a ring.
        h = v.co.z - y
        reach = math.hypot(h, -v.co.y - z)
        if reach > r + .03 and h > 0:
            v.co.z += .030 * (h / reach) ** 3
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = c.new_object(f"flare{side}{z}", bm, "primary", "body", 32)
    c.bevel(ob, .003, 2, 40)
    for k in range(7):
        a = 1.45 + k * (TAU - 2.9) / 6
        road.lathe_x(f"flarebolt{side}{z}{k}", [(.009, 0), (.009, side * .004), (0, side * .005)], (side * .9165, y - (r + .032) * math.cos(a), z + (r + .032) * math.sin(a)), "metal", segments=8)


# ---------- cabin ----------

ROOF = [(-.74, .935), (-.68, .958), (-.13, 1.348), (-.04, 1.378), (.40, 1.392), (.49, 1.392), (1.22, 1.374), (1.34, 1.352), (1.80, .985), (1.88, .945)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.655, .650, .560, .556, .556, .556, .548, .544, .600, .612]
    x3 = [.690, .688, .684, .684, .684, .684, .680, .678, .672, .672]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .05 if i < 2 else .03 if i < 4 else 0
        x1 = x2[i] - .05
        base = .938
        rows.append([(0, y, z), (x1 * .55, y - .004, z + wrap * .2), (x1, y - .012, z + wrap * .8), (x2[i], y - .030, z + wrap), (x3[i], base + .010, z + wrap), (x3[i] + .012, base - .020, z + wrap)])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 7 and j <= 1:
            return "rearglass"
        if j == 3 and i in (1, 2, 3):
            return "doorglass"
        if j == 3 and i == 5:
            return "sideglass"
        if 3 <= i <= 6 and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={2: .8, 3: .9, 4: .8}, crease_rows={1: .9, 2: .85, 3: .5, 4: .9, 5: .9, 6: .85, 7: .9, 8: .9}, level=3)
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
            panel(name, bm, "primary", gap=.0012, thick=.026)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.002, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .007
            c.new_object(name, bm, "glass", part="glass")

    # Louvres over the rear window, on two rails.
    slope = math.atan2(roof_y(1.40) - roof_y(1.75), .35)
    for k in range(9):
        z = 1.385 + k * .046
        w = .98 + .11 * (z - 1.36) / .4
        box(f"rearlouvre{k}", (w, .008, .052), (0, roof_y(z) + .026, z), "trim", rot=(slope * .35, 0, 0), edge=.002, segments=1)
    for x in (-.46, 0, .46):
        strip(f"louvrerail{x}", [(x, roof_y(z) + .012, z) for z in (1.37, 1.55, 1.77)], (1, 0, 0), .014, "trim", depth=.020, depth_dir=(0, .8, .6))
    # Roof vent, whip antenna, rain gutters.
    rows = [[(0, roof_y(z) + h, z), (w * .85, roof_y(z) + h * .95, z), (w, roof_y(z) - .010, z)] for z, w, h in ((.06, .15, .060), (.10, .165, .070), (.28, .16, .052), (.46, .12, .006))]
    panels, _ = cage(rows, lambda i, j: "vent", crease_cols={1: .85}, crease_rows={0: 1, 1: .5}, level=2)
    c.flip_to(panels["vent"], (0, 1, 0))
    panel("roofvent", panels["vent"], "primary", gap=0, thick=.012)
    box("ventmouth", (.27, .050, .008), (0, roof_y(.09) + .026, .085), "rubber", edge=0)
    lathe("antbase", [(.020, 0), (.018, .012), (.007, .030), (0, .032)], (.18, roof_y(.72), .72), "rubber", segments=16)
    tube("antenna", [(.18, roof_y(.72) + .02, .72), (.182, 1.66, .80), (.186, 1.90, .93)], .0032, "trim", sides=6)
    for side in (-1, 1):
        strip(f"gutter{side}", [(side * .566, roof_y(z) - .022, z) for z in (-.02, .3, .7, 1.1, 1.30)], (1, 0, 0), .012, "trim", depth=.010, depth_dir=(0, 1, 0))
    for x0, x1 in ((-.50, -.02), (.02, .50)):
        tube(f"wiper{x0}", [(x0 + (x1 - x0) * t, roof_y(-.67 + .10 * t) + .012, -.67 + .10 * t + .03 * ((x0 + (x1 - x0) * t) / .6) ** 2) for t in (0, .5, 1)], .005, "rubber", sides=6)
    # Roll cage behind the seats.
    for side in (-1, 1):
        tube(f"cagehoop{side}", [(side * .50, FLOOR_Y, .78), (side * .52, .95, .76), (side * .47, 1.30, .72), (0, 1.335, .72)], .019, "metal", sides=10)
        tube(f"cagefront{side}", [(side * .47, 1.30, .72), (side * .49, 1.31, .10), (side * .56, 1.00, -.48), (side * .58, .60, -.60)], .017, "metal", sides=10)
        tube(f"cagerear{side}", [(side * .47, 1.28, .72), (side * .50, .80, 1.55)], .017, "metal", sides=10, smooth_curve=False)
    tube("cagecross", [(-.50, .45, .78), (.46, 1.28, .73)], .017, "metal", sides=10, smooth_curve=False)


# ---------- front ----------

def nose_z(x):
    return -2.00 + .10 * (abs(x) / .8) ** 2


def face(name, rows, ids, zone, part, **kw):
    """Rows of (y, dz) across the front, from the centre line to the corner."""
    xs = (0, .22, .42, .56, .66, .725)
    grid = [[(x, y, nose_z(x) + dz) for x in xs] for y, dz in rows]
    panels, _ = cage(grid, ids, level=2, **kw)
    for key, bm in panels.items():
        c.flip_to(bm, (0, 0, -1))
        panel(name + key, bm, zone, part, gap=.0015, thick=.04)


def build_front(part):
    # Grille panel with rectangular lamps, all recessed in one black frame.
    face("frame", ((.772, .000), (.760, -.012), (.748, .030), (.612, .036), (.600, -.010), (.585, .0)), lambda i, j: "grille", "trim", "body", crease_rows={1: .9, 2: .9, 3: .9, 4: .9}, crease_cols={5: 1})
    for k in range(8):
        box(f"bar{k}", (.70, .006, .022), (0, .622 + k * .0165, nose_z(0) + .018), "metal", rot=(.2, 0, 0), edge=.002, segments=1)
    for side in (-1, 1):
        x = side * .535
        box(f"lampback{side}", (.25, .125, .02), (x, .680, nose_z(.535) + .036), "steel", edge=.008)
        box(f"lampglass{side}", (.225, .100, .012), (x, .680, nose_z(.535) + .016), "head", edge=.012, segments=3)
        for k in range(4):
            box(f"lampline{side}{k}", (.005, .102, .004), (x - .075 + k * .05, .680, nose_z(.535) + .008), "steel", edge=0)
        box(f"indicator{side}", (.050, .100, .020), (side * .700, .680, nose_z(.70) + .020), "amber", rot=(0, side * -.30, 0), edge=.008)
    lathe("badge", [(.024, 0), (.024, -.008), (.017, -.010), (.017, 0)], (0, .682, nose_z(0) + .008), "steel", axis="z", segments=24, start=.7, sweep=5.2)
    # Bumper: black, square, with an air intake and driving lights behind covers.
    face("bumper", ((.585, -.010), (.575, -.060), (.500, -.075), (.440, -.075), (.330, -.066), (.285, -.030), (.270, .06)),
         lambda i, j: None if (i == 3 and j <= 1) else "shell", "accent", part, crease_rows={1: .8, 2: .3, 3: .9, 4: .9, 5: .7}, crease_cols={2: .9})
    box("intakeback", (.84, .12, .02), (0, .385, nose_z(0) + .10), "rubber", part, edge=0)
    for k in range(26):
        box(f"core{k}", (.004, .10, .010), (-.40 + k * .032, .385, nose_z(0) + .080), "metal", part, edge=0)
    for side in (-1, 1):
        box(f"towstrap{side}", (.030, .010, .085), (side * .30, .315, nose_z(.3) - .095), "belt", part, rot=(.35, 0, 0), edge=.003)
    # Skid plate under the engine.
    rows = [[(x, y, z) for x in (0, .25, .50, .62)] for y, z in ((.272, -1.99), (.215, -1.82), (.200, -1.40), (.205, -1.05))]
    panels, _ = cage(rows, lambda i, j: "skid", crease_rows={1: .7}, level=2)
    c.flip_to(panels["skid"], (0, -1, 0))
    panel("skid", panels["skid"], "steel", part, gap=0, thick=.010)
    # Pod of four lamps on the hood edge.
    tube("podbar", [(-.56, .835, -1.985), (-.50, .845, -2.005), (.50, .845, -2.005), (.56, .835, -1.985)], .012, "metal", part, sides=10)
    for k, x in enumerate((-.42, -.145, .145, .42)):
        at = (x, .862, -2.045)
        lathe(f"pod{k}", [(0, .085), (.045, .080), (.085, .050), (.098, .010), (.098, -.012), (.092, -.018), (.088, -.008), (0, -.006)], at, "trim", part, axis="z", segments=36)
        lathe(f"podlens{k}", [(.086, -.008), (.060, -.018), (0, -.022)], at, "head", part, axis="z", segments=32)
        lathe(f"podring{k}", [(.096, -.016), (.099, -.020), (.090, -.022)], at, "steel", part, axis="z", segments=36)
        box(f"podfoot{k}", (.028, .05, .03), (x, .795, -1.985), "metal", part, edge=.004)


# ---------- tail ----------

def tail_z(x):
    return 1.98 - .06 * (abs(x) / .8) ** 2


def build_tail(part):
    xs = (0, .22, .40, .50, .62, .735)
    grid = [[(x, y, tail_z(x) + dz) for x in xs] for y, dz in ((.932, -.02), (.920, .006), (.840, .016), (.700, .020), (.600, .016), (.590, -.02))]
    panels, _ = cage(grid, lambda i, j: None if (i == 2 and j >= 3) else "tail", crease_rows={1: .9, 2: .8, 3: .8, 4: .9}, crease_cols={3: .9, 5: 1}, level=2)
    c.flip_to(panels["tail"], (0, 0, 1))
    panel("tailpanel", panels["tail"], "primary", gap=.0015, thick=.04)
    for side in (-1, 1):
        # Square lamps in three blocks: brake, tail, amber and white.
        x = side * .617
        turn = side * .10
        box(f"lampbed{side}", (.235, .140, .02), (x, .770, tail_z(.617) - .016), "rubber", rot=(0, turn, 0), edge=0)
        for k, (dx, w, zone) in enumerate(((-.075, .070, "tail"), (.002, .070, "tail"), (.076, .062, "amber"))):
            box(f"lamp{side}{k}", (w, .070, .018), (x + side * dx, .794, tail_z(.617) + .004 - .010 * k * .5), zone, rot=(0, turn, 0), edge=.005)
        box(f"lampred{side}", (.144, .040, .018), (x - side * .036, .732, tail_z(.617) + .004), "tail", rot=(0, turn, 0), edge=.005)
        box(f"lampwhite{side}", (.062, .040, .018), (x + side * .076, .732, tail_z(.617) - .003), "reverse", rot=(0, turn, 0), edge=.005)
        for k in range(5):
            box(f"rib{side}{k}", (.225, .003, .006), (x, .718 + k * .024, tail_z(.617) + .014), "rubber", rot=(0, turn, 0), edge=0)
    box("numberboard", (.30, .20, .006), (0, .765, tail_z(0) + .022), "plate", edge=.002)
    box("hatchhandle", (.12, .020, .014), (0, .885, tail_z(0) + .014), "trim", edge=.005)
    # Bumper and valance.
    grid = [[(x, y, tail_z(x) + dz) for x in (0, .25, .48, .64, .745)] for y, dz in ((.590, -.01), (.580, .060), (.520, .072), (.455, .070), (.440, .030), (.400, -.02))]
    panels, _ = cage(grid, lambda i, j: "bumper", crease_rows={1: .85, 2: .3, 3: .85}, crease_cols={4: 1}, level=2)
    c.flip_to(panels["bumper"], (0, 0, 1))
    panel("rearbumper", panels["bumper"], "accent", part, gap=0, thick=.03)
    box("valance", (1.12, .15, .03), (0, .355, 1.90), "trim", part, edge=.008)
    for k in range(6):
        box(f"valancefin{k}", (.008, .085, .16), (-.375 + k * .15, .285, 1.86), "trim", part, edge=.002, segments=1, taper=(1, .7))
    road.tailpipe("pipe", .36, .335, 2.035, .045, part)
    lathe("tow", [(.030 + .008 * math.cos(q * TAU / 8), .008 * math.sin(q * TAU / 8)) for q in range(9)], (-.40, .375, 2.000), "caliper", part, axis="z", segments=22)
    for side in (-1, 1):
        box(f"boxsection{side}", (.05, .06, .30), (side * .42, .40, 1.82), "metal", part, edge=.006)


def build_wing(part):
    """A tall two-element wing above the tailgate with end plates and a centre strut."""
    section = ((-.012, -.150), (.004, -.156), (.020, -.090), (.027, 0), (.034, .105), (.036, .150), (.026, .150), (.012, .02), (-.006, -.08), (-.012, -.150))
    span, y0, zc = .80, 1.478, 1.46
    rows = [[(span * k / 5, y0 + dy, zc + dz) for dy, dz in section] for k in range(6)]
    panels, _ = cage(rows, lambda i, j: "wing", crease_cols={0: 1, 5: .95, 6: .95, 9: 1}, level=2)
    bm = panels["wing"]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("wing", bm, "primary", part)
    box("gurney", (span * 2, .022, .004), (0, y0 + .046, zc + .150), "accent", part, edge=.001, segments=1)
    for side in (-1, 1):
        prism(f"end{side}", [(-.005, -.085), (.005, -.085), (.005, .075), (-.005, .075)], .36, (side * (span + .004), y0, zc - .19), "primary", part, edge=.003)
        tube(f"stay{side}", [(side * .50, roof_y(1.25) - .01, 1.25), (side * .52, y0 - .005, zc - .06)], .009, "metal", part, sides=8, smooth_curve=False)
        tube(f"stay2{side}", [(side * .56, 1.08, 1.72), (side * .54, y0 + .005, zc + .06)], .009, "metal", part, sides=8, smooth_curve=False)
    for x in (-.27, 0, .27):
        box(f"strut{x}", (.012, .10, .10), (x, y0 - .055, zc - .11), "metal", part, edge=.003, taper=(1, .7))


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
    for side, tag in ((-1, "L"), (1, "R")):
        box(f"handle{side}", (.012, .026, .125), (side * .784, .800, .34), "trim", edge=.005)
        # Mirror: a square housing on the door corner.
        box(f"mirror{side}", (.150, .105, .085), (side * .845, 1.000, -.50), "trim", rot=(0, side * -.15, 0), edge=.018, segments=3, taper=(.92, .9))
        box(f"mirrorfoot{side}", (.09, .035, .05), (side * .745, .965, -.49), "trim", edge=.008)
        box(f"mirrorglass{side}", (.125, .080, .004), (side * .845, .998, -.455), "mirror", rot=(0, side * -.15, 0), edge=.001, segments=1)
        # Rubbing strip and sill.
        strip(f"rubstrip{side}", [(side * .797, .585, z) for z in (-.80, -.4, 0, .4, .80)], (0, 1, 0), .034, "accent", depth=.012, depth_dir=(side, 0, 0))
        rows = [[(side * (.765 + a), y, z) for a, y in ((-.02, .262), (.030, .255), (.048, .215), (.040, .172), (-.08, .165))] for z in (-.83, -.4, 0, .4, .83)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .8, 2: .85, 3: .85}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "accent", "sideSkirts_stock", gap=0, thick=.01)
        # Vent in the rear pillar.
        for k in range(4):
            box(f"pillarvent{side}{k}", (.008, .010, .11), (side * .672, 1.02 + k * .024, 1.42), "trim", rot=(0, 0, side * .3), edge=.002, segments=1)
        box(f"sidemark{side}", (.008, .024, .07), (side * .742, .700, -1.80), "amber", rot=(0, side * .06, 0), edge=.003)

    hood = solid["hood"]
    for side in (-1, 1):
        for k in range(6):
            z = -1.42 + k * .050
            hit = c.surface_hit(hood, side * .27, z)
            if hit:
                box(f"hoodvent{side}{k}", (.24, .007, .034), (side * .27, hit[0].z + .006, z), "trim", "hood_stock", rot=(.35, 0, 0), edge=.002, segments=1)
        hit = c.surface_hit(hood, side * .27, -1.295)
        box(f"hoodventbed{side}", (.26, .003, .33), (side * .27, hit[0].z + .001, -1.295), "rubber", "hood_stock", rot=(.09, 0, 0), edge=0)
        for z in (-1.86, -.80):
            hit = c.surface_hit(hood, side * .46, z)
            if hit:
                lathe(f"pin{side}{z}", [(.017, -.004), (.017, .004), (.008, .006), (.006, .015), (0, .016)], (side * .46, hit[0].z, z), "steel", "hood_stock", segments=14)

    box("floor", (1.40, .03, 1.75), (0, .185, 0), "trim", edge=.008)
    box("floorF", (.96, .16, 1.15), (0, .30, -1.36), "rubber", edge=.02)
    box("floorR", (.96, .16, 1.15), (0, .32, 1.36), "rubber", edge=.02)
    tube("propshaft", [(0, .195, -.9), (0, .195, 1.0)], .035, "metal", sides=12, smooth_curve=False)
    lathe("rearaxle", [(0, -.10), (.075, -.09), (.095, 0), (.075, .09), (0, .10)], (0, .30, 1.24), "metal", axis="z", segments=20)
    tube("exhaust", [(.22, .19, -.6), (.24, .185, .4), (.34, .24, 1.1), (.36, .33, 1.6), (.36, .335, 1.95)], .028, "rust", sides=10)
    for side in (-1, 1):
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .50, .74), (side * .485, .44, a["z"]), "rubber", edge=0)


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
