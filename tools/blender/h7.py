"""The Tessark 31: a wide, low road car with its engine behind the seats.
blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,side] [--export]

The body is one subdivision surface cut into panels, so highlights run on across the gaps.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import carlib as c  # noqa: E402
import road  # noqa: E402
from carlib import G, box, cage, lathe, panel, prism, strip, tube  # noqa: E402
from shell import Shell  # noqa: E402

TAU = math.tau
# Keep in step with PLAYER_SPECS.h7 in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.40, x=.85, r=.335, w=.255)
REAR = dict(z=1.30, x=.815, r=.355, w=.325)
ARCHES = ((FRONT["r"] + .012, FRONT["z"], .378), (REAR["r"] + .012, REAR["z"], .398))
FLOOR_Y = .13


# ---------- body ----------

Z = [-2.26, -2.08, -1.80, -1.40, -1.00, -.65, -.15, .35, .75, 1.05, 1.30, 1.65, 2.02, 2.20]
# One line per column, from the centre line out and down to the sill: x and y at each station.
COLS = [
    ([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
     [.56, .64, .712, .772, .812, .84, .86, .88, .886, .884, .876, .862, .838, .818]),
    ([.26, .28, .3, .31, .31, .31, .31, .31, .3, .3, .29, .28, .27, .26],
     [.56, .632, .698, .752, .795, .828, .85, .874, .882, .881, .874, .86, .836, .816]),
    ([.42, .46, .49, .5, .52, .54, .55, .55, .55, .54, .53, .5, .47, .45],
     [.555, .622, .682, .735, .772, .79, .805, .842, .866, .876, .876, .862, .836, .815]),
    ([.5, .555, .59, .595, .6, .6, .6, .615, .63, .64, .64, .63, .61, .595],
     [.565, .662, .77, .822, .8, .782, .795, .848, .89, .916, .92, .898, .857, .831]),
    ([.66, .73, .775, .785, .775, .755, .752, .775, .805, .82, .825, .812, .782, .755],
     [.572, .69, .812, .862, .828, .792, .806, .866, .91, .936, .938, .912, .866, .838]),
    ([.79, .87, .925, .942, .922, .892, .888, .908, .938, .952, .957, .945, .912, .884],
     [.56, .655, .752, .792, .77, .75, .768, .815, .85, .868, .87, .85, .815, .794]),
    ([.835, .925, .972, .985, .952, .92, .908, .915, .958, .985, .996, .985, .955, .928],
     [.47, .53, .6, .64, .61, .59, .59, .605, .64, .668, .685, .692, .694, .692]),
    ([.845, .935, .975, .982, .962, .94, .935, .945, .968, .982, .99, .978, .95, .922],
     [.33, .33, .34, .36, .33, .285, .28, .3, .345, .39, .42, .465, .505, .515]),
    ([.8, .89, .935, .945, .935, .92, .915, .922, .942, .952, .957, .948, .926, .905],
     [.19, .165, .158, .155, .15, .145, .145, .148, .155, .17, .22, .29, .355, .37]),
]


SHELL = Shell(Z, COLS, {0: .30, 1: .20, 2: .06, 12: -.05, 13: -.14}, edge=5, power=2.2)


def at_z(table, z):
    """Value of a per-station table at any z."""
    for k in range(len(Z) - 1):
        if z <= Z[k + 1]:
            t = max(0, (z - Z[k]) / (Z[k + 1] - Z[k]))
            return table[k] + (table[k + 1] - table[k]) * t
    return table[-1]


def top_at(x, z):
    """Height of the body's upper surface, from the middle out to the haunch."""
    x = abs(x)
    line = [(at_z(xs, z), at_z(ys, z)) for xs, ys in COLS[:6]]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / max(1e-6, x1 - x0)
    return line[-1][1]


def body_ids(i, j):
    if 4 <= i <= 9 and j <= 1:
        return None  # cabin
    if i >= 10 and j <= 1:
        return "cover"  # over the engine
    if i == 0 and j <= 1:
        return "nosecap"
    if i <= 3 and j <= 1:
        return "hood"
    if i <= 4 and j >= 2:
        return "fender"
    if i <= 6:
        return "door"
    if i == 7:
        return None if j == 5 else "quarter"
    if i >= 12 and j >= 5:
        return "corner"
    return "haunch"


def build_body():
    panels, whole = cage(
        SHELL.rows(), body_ids,
        crease_cols={1: lambda i: .8 if i < 4 else 0, 2: .95, 3: .88, 4: lambda i: .75 if i < 5 else .4, 5: lambda i: .98 if i < 8 else .55, 6: lambda i: .35 if i < 8 else .7, 7: .8, 8: 1},
        crease_rows={8: lambda j: 0.25 if j > 2 else 0}, level=3)
    # The panels share one orientation; the hood shows whether it is the right one.
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    # A dark skin just under the panels, seen through the gaps; open where the cabin is.
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .56 and -1.02 < -f.calc_center_median().y < 1.30], context="FACES")
    road.cut_arches(whole, ARCHES)
    whole.normal_update()
    for v in whole.verts:
        v.co -= v.normal * 0.016
    skin = c.new_object("skin", whole, "trim")
    dec = skin.modifiers.new("dec", "DECIMATE")
    dec.ratio = 0.14
    c.apply_modifiers(skin)

    solid = {}
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name in ("hood", "nosecap", "cover"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.003, edge=.004)
            continue
        if name in ("fender", "haunch", "corner", "quarter", "door"):
            road.cut_arches(bm, ARCHES)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", dents=0.0008, seed=1, thick=.022)
        solid[name + "_R"] = panel(name + "_R", right, "primary", dents=0.0008, seed=2, thick=.022)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r - .004, .52, .925)
    return solid


# ---------- cabin ----------

ROOF = [(-1.10, .800), (-1.01, .842), (-.28, 1.112), (-.18, 1.138), (.12, 1.168), (.42, 1.150), (.56, 1.120), (1.12, .958), (1.292, .880)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.575, .565, .452, .452, .458, .454, .452, .476, .486]
    x3 = [.612, .605, .592, .592, .598, .604, .606, .586, .560]
    x4 = [.625, .622, .628, .630, .638, .640, .634, .604, .574]
    drop = [.010, .016, .036, .036, .036, .036, .034, .022, .010]
    y3 = [.782, .790, .805, .808, .820, .850, .866, .894, .872]
    y4 = [.752, .758, .770, .774, .786, .814, .828, .856, .840]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .16 if i < 2 else .08 if i == 2 else .03 if i == 3 else 0
        x1 = x2[i] - .046
        rows.append([(0, y, z), (x1 * .52, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .55, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], y3[i], z + wrap * 1.1), (x4[i], y4[i], z + wrap * 1.1)])
    for i in range(4, len(ROOF)):
        # Behind the doors: stand clear of the haunch, then dive into it steeply, so that the joint is one clean line.
        z = ROOF[i][0]
        inner, outer = rows[i][4], rows[i][5]
        rows[i][4] = (inner[0], top_at(inner[0], z) + .016, inner[2])
        rows[i][5] = (inner[0] + .010, top_at(inner[0] + .010, z) - .050, outer[2])
    end = 1.292
    rows[-1] = [(x, top_at(x, end) - (.0005 if k < 4 else .030), end) for k, (x, _, _) in enumerate(rows[-1])]

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 6 and j <= 1:
            return "rearglass"
        if j == 3 and 1 <= i <= 4:
            return "sideglass" if i > 1 else "quarterglass"
        if i in (3, 4) and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={2: .5, 3: .72, 4: .6}, crease_rows={1: .85, 2: .6, 3: .3, 5: .5, 6: .5, 7: .85})
    panels["roof"].normal_update()
    inside_out = sum(f.normal.z for f in panels["roof"].faces) < 0
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name == "frame":
            panel("frame", bm, "primary", gap=.0008, thick=.028)
        elif name == "roof":
            # An inner skin, so the headlining shows from inside.
            lining = bm.copy()
            for v in lining.verts:
                v.co.z -= .026
            bmesh.ops.reverse_faces(lining, faces=lining.faces)
            c.new_object("lining", lining, "interior")
            panel("roof", bm, "primary", gap=.0008)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.0016, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .005
            c.new_object(name, bm, "glass", part="glass")
    for side in (-1, 1):
        # Seal along the side glass, and a thin bright line at its foot.
        strip(f"seal{side}", [(side * (x + .006), y + .004, z) for x, y, z in ((.598, .808, -.62), (.594, .808, -.25), (.597, .818, .10), (.603, .846, .38))], (0, 1, 0), .010, "trim", depth=.007, depth_dir=(side, 0, 0))
    # A dark seal in the joint between cabin and haunch.
    for side in (-1, 1):
        points = []
        for k in range(15):
            z = .50 + k * .056
            x = .604 + (.566 - .604) * max(0, (z - .56) / .73)
            points.append((side * (x + .013), top_at(x + .013, z) + .0015, z))
        strip(f"cabinseal{side}", points, (1, 0, 0), .007, "rubber", depth=.004, depth_dir=(0, 1, 0))
    # Behind the glass: a shelf, and the engine's plenum under it.
    box("shelf", (1.02, .02, .60), (0, .800, 1.02), "interior", edge=.004)
    for side in (-1, 1):
        box(f"plenum{side}", (.15, .050, .40), (side * .13, .835, 1.02), "steel", edge=.020, segments=4)
    # Wipers and the scuttle they sit on.
    strip("scuttle", [(x, .806 - .02 * (x / .5) ** 2, -1.075 + .13 * (x / .56) ** 2) for x in (-.46, -.32, -.16, 0, .16, .32, .46)], (0, .3, 1), .07, "rubber", depth=.012, depth_dir=(0, 1, 0))
    for x0, x1 in ((-.42, .02), (.06, .46)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-1.0 + .16 * t) + .012 - .010 * abs(x0 + (x1 - x0) * t), -1.00 + .16 * t + .13 * ((x0 + (x1 - x0) * t) / .56) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .005, "rubber", sides=6)


# ---------- engine cover ----------

def build_cover(solid):
    """A closed, painted cover with two rows of outlets that fan out towards the tail."""
    cover = solid["cover"]
    for side in (-1, 1):
        for k in range(5):
            z = 1.47 + k * .088
            a, b = .085 + k * .012, .400 - k * .010
            points = []
            for n in range(9):
                x = a + (b - a) * n / 8
                hit = c.surface_hit(cover, side * x, z + .050 * (n / 8) ** 1.5)
                if hit:
                    points.append((side * x, hit[0].z, z + .050 * (n / 8) ** 1.5))
            if len(points) > 3:
                strip(f"outletbed{side}{k}", [(x, y + .0006, q) for x, y, q in points], (0, 0, 1), .050, "rubber", depth=.0015, depth_dir=(0, 1, 0))
                strip(f"outlet{side}{k}", [(x, y + .004, q - .010) for x, y, q in points], (0, .18, 1), .036, "primary", depth=.006, depth_dir=(0, 1, 0))
    # Flush filler flap on the right haunch.
    hit = c.surface_hit(solid["haunch_R"], .72, 1.02)
    if hit:
        point, normal = hit
        roll, pitch = math.atan2(normal.x, normal.z), math.atan2(-normal.y, normal.z)
        lathe("flapgap", [(.062, 0), (.062, .0012), (.057, .0012), (.057, 0)], (.72, point.z, 1.02), "rubber", segments=40, rot=(-pitch, 0, -roll))


# ---------- tail: a painted panel with a hook of light in each corner ----------

def tail_z(x):
    return SHELL.end_z(1, x)


def tail_y(x, y):
    """Heights above .60 follow the upper edge of the body."""
    return y if y <= .60 else .60 + (y - .60) * (SHELL.end_height(1, x) - .60) / .218


def tail_reach(y):
    if y > .60:
        return .926
    return SHELL.side_x(y, 2.20) - .001 if y > .375 else .904 - (.375 - y) * .85


LAMP_IN, LAMP_OUT, LAMP_TOP = .436, .875, .752


def lamp_low(x):
    """Lower edge of the upper arm: it closes to a point towards the middle of the car."""
    t = min(1, max(0, (x - LAMP_IN) / (.741 - LAMP_IN)))
    return .7495 - .0595 * t ** .85


def lamp_in(y):
    """Inner edge of the arm that turns down: it leans outwards and gets narrower."""
    t = min(1, max(0, (.690 - y) / .155))
    return .741 + .066 * t ** 1.3


def build_tail(part):
    shares = (0, .25, .471, .66, .80, .945, 1)
    #        height, outwards, outwards inside the recess
    rows = ((.818, 0, 0), (.806, .012, .012), (.752, .026, .026), (.690, .034, .034), (.676, .044, .044), (.660, .048, .026),
            (.578, .058, .032), (.558, .064, .060), (.535, .066, .066), (.512, .052, .052), (.345, .046, .046), (.322, .062, .062), (.225, .015, .015))
    # The shut line of the lid rises from the middle to the point of each lamp.
    shut = {0: .700, 1: .708, 2: .7495, 3: lamp_low(.66 * .926), 4: .690, 5: .690, 6: .690}
    grid = []
    for i, (y, out, recess) in enumerate(rows):
        row = []
        for j, share in enumerate(shares):
            h = shut[j] if i == 3 else y - (.014 - (.752 - shut[j]) * .22 if i == 4 and j <= 2 else 0) if i != 4 or j > 2 else shut[j] - .016
            x = share * tail_reach(y)
            if j == 4 and 3 <= i <= 8:
                x = lamp_in(y)
            o = recess if j <= 2 else (out + recess) / 2 if j == 3 else out
            row.append((x, tail_y(x, h), tail_z(x) + o * (1 - (x / tail_reach(y)) ** 5)))
        grid.append(row)

    def ids(i, j):
        if i == 2 and j in (2, 3, 4):
            return "lens"  # upper arm of the lamp
        if 3 <= i <= 7 and j == 4:
            return "lens"  # the arm that turns down
        if i == 9 and j <= 4:
            return None  # open grille
        if i >= 11:
            return "lower"
        if i <= 2 and j == 5:
            return "tip"  # runs into a sharp corner, where a deep fold would stick out
        return "lid" if i <= 2 else "shell"
    panels, _ = cage(grid, ids, level=3,
                     crease_rows={1: .45, 2: lambda j: .3 if j < 2 else .9, 3: lambda j: .95 if j < 2 else .55, 4: .55, 5: lambda j: .7 if j < 3 else .2, 6: lambda j: .7 if j < 3 else .2, 7: .45, 8: .5, 9: .85, 10: .85, 11: .8},
                     crease_cols={3: lambda i: .5 if 4 <= i <= 6 else 0, 4: lambda i: .45 if i < 8 else .85, 5: lambda i: .9})
    # A clear cover over both arms, flush with the metal around it.
    lens = panels["lens"]
    c.flip_to(lens, (0, 0, 1))
    bmesh.ops.inset_region(lens, faces=lens.faces[:], thickness=.0015, use_boundary=True)
    c.new_object("taillens", lens, "mirror", part="glass")
    for key, zone, where, gap, deep in (("lid", "primary", "body", .0018, .055), ("tip", "primary", "body", 0, .004), ("shell", "primary", part, .0010, .055), ("lower", "trim", part, .0010, .055)):
        c.flip_to(panels[key], (0, 0, 1))
        panel("tail" + key, panels[key], zone, where, gap=gap, thick=deep, edge=.003 if deep > .01 else .001)

    wide = [k * .84 / 14 for k in range(-14, 15)]
    strip("grillebed", [(x, .428, tail_z(x) - .045) for x in wide], (0, 1, 0), .22, "rubber", part, depth=.010, depth_dir=(0, 0, 1))
    for k in range(5):
        reach = .945 * tail_reach(.365 + k * .032) + .012
        strip(f"grillebar{k}", [(x * reach / .84, .365 + k * .032, tail_z(x * reach / .84) + .010) for x in wide], (0, 1, 0), .008, "trim", part, depth=.022, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        def at(x, y, dz=0.0):
            return (side * x, tail_y(x, y), tail_z(x) + dz)
        # Housing: black, deep, stepped towards the lens.
        arm = [LAMP_IN - .02 + k * .042 for k in range(12)]
        strip(f"lampbed{side}", [at(x, .720, -.040) for x in arm], (0, 1, 0), .120, "rubber", depth=.010, depth_dir=(0, 0, 1))
        box(f"lampbed2{side}", (.20, .27, .010), at(.812, .622, -.042), "rubber", rot=(0, side * .33, 0), edge=0)

        # The light keeps to the middle of the opening: a point inside, full width at the corner, narrower again below.
        path = []
        for x in (.468, .520, .580, .640, .695, .738):
            low = lamp_low(x)
            path.append((x, (LAMP_TOP + low) / 2 + .001, (LAMP_TOP - low) * .29))
        path += [(.778, .7135, .0180), (.8045, .694, .0185)]
        for y in (.664, .632, .600, .572, .552):
            inner = lamp_in(y)
            path.append(((inner + LAMP_OUT) / 2 + .001, y, (LAMP_OUT - inner) * .27))

        def ribbon(name, zone, scale, lift, deep, shift=0.0, first=0):
            rows_ = []
            points = path[first:]
            for n, (x, y, w) in enumerate(points):
                (xa, ya, _), (xb, yb, _) = points[max(0, n - 1)], points[min(len(points) - 1, n + 1)]
                dx, dy = xb - xa, yb - ya
                d = math.hypot(dx, dy)
                nx, ny = -dy / d, dx / d
                mx, my = x - nx * w * shift, y - ny * w * shift
                h = w * scale
                rows_.append([at(mx + nx * h, my + ny * h, lift - deep), at(mx + nx * h * .8, my + ny * h * .8, lift), at(mx - nx * h * .8, my - ny * h * .8, lift), at(mx - nx * h, my - ny * h, lift - deep)])
            panels, _ = cage(rows_, lambda i, j: "lens", crease_cols={0: 1, 1: .6, 2: .6, 3: 1}, level=2, mirror=False)
            c.flip_to(panels["lens"], (0, 0, 1))
            c.new_object(f"{name}{side}", panels["lens"], zone)
        ribbon("lampframe", "trim", 1.55, -.010, .024)
        ribbon("lampglass", "tail", 1.0, .002, .020)
        ribbon("lampcore", "rubber", .17, .004, .010)
        # The indicator: a thin second line inside the arm that turns down.
        ribbon("lampamber", "amber", .16, -.004, .012, shift=1.42, first=7)
        box(f"white{side}", (.075, .014, .008), (side * .50, .285, tail_z(.50) + .050), "reverse", part, rot=(0, side * .14, 0), edge=.003, segments=2)
        # One large pipe on each side, in the grille.
        road.tailpipe(f"pipe{side}", side * .515, .428, tail_z(.515) + .086, .064, part, zone="mirror")
        lathe(f"pipesurround{side}", [(.086, -.06), (.086, -.004), (.079, .004), (.071, -.004), (.071, -.06)], (side * .515, .428, tail_z(.515) + .036), "steel", part, axis="z", segments=40)
        box(f"reflector{side}", (.110, .014, .008), (side * .64, .285, tail_z(.64) + .046), "tail", part, rot=(0, side * .18, 0), edge=.003)
        # Outlet behind the rear wheel, in the corner of the bumper.
        for k in range(3):
            y = .600 - k * .040
            hit = c.surface_hit(HELD_CORNER[side], 0, 2.085, down=(-side, 0, 0), start=(side * 1.4, y, 0))
            if hit:
                box(f"cornerslot{side}{k}", (.010, .018, .085), (side * (abs(hit[0].x) - .003), y, 2.085), "rubber", rot=(0, side * .20, 0), edge=.004)
    box("plateframe", (.36, .115, .012), (0, .428, tail_z(0) + .046), "metal", part, edge=.004)
    box("plate", (.335, .092, .006), (0, .428, tail_z(0) + .054), "plate", part, edge=.002)
    # Diffuser: a floor that rises between five blades.
    rows_ = [[(x, y, z) for x in (0, .22, .43, .60)] for y, z in ((.120, 1.62), (.130, 1.84), (.172, 2.06), (.228, 2.215))]
    panels, _ = cage(rows_, lambda i, j: "ramp", level=2)
    c.flip_to(panels["ramp"], (0, -1, 0))
    panel("ramp", panels["ramp"], "trim", part, gap=0, thick=.012, edge=.004)
    for x in (-.50, -.25, 0, .25, .50):
        prism(f"strake{x}", [(-.004, 0), (.004, 0), (.003, .085), (-.003, .085)], .40 - .10 * abs(x), (x, .140, 1.80 + .08 * abs(x)), "trim", part, edge=.002)


HELD_CORNER = {}


def build_wing(part):
    """The deck turns up into one wide, painted edge with a thin dark blade on top."""
    rows = []
    for x, h in ((0, .062), (.26, .062), (.48, .059), (.62, .046), (.71, .024), (.755, .004)):
        y, z = SHELL.end_height(1, x) - .003, tail_z(x)
        rows.append([(x, top_at(x, z - .300) - .012, z - .300), (x, top_at(x, z - .200) - .004 + h * .20, z - .200), (x, y + h * .66, z - .090), (x, y + h, z + .012), (x, y + h * .84, z + .020), (x, y - .012, z - .004)])
    panels, _ = cage(rows, lambda i, j: "lip", crease_cols={3: .85, 4: .8, 0: 1, 5: 1}, level=2)
    c.flip_to(panels["lip"], (0, 1, 0))
    panel("decklip", panels["lip"], "primary", part, gap=0, thick=.010, edge=.002)
    strip("blade", [(x, SHELL.end_height(1, x) - .003 + h, tail_z(x) + .010) for x, h in ((-.60, .052), (-.44, .060), (-.22, .063), (0, .063), (.22, .063), (.44, .060), (.60, .052))], (0, .25, 1), .042, "trim", part, depth=.007, depth_dir=(0, 1, 0))


# ---------- front ----------

FX = [0, .20, .40, .56, .68, .765, .835]
FZ = [-2.26 + .30 * (x / .9) ** 2.2 for x in FX]


def fz(x):
    return -2.26 + .30 * (abs(x) / .9) ** 2.2


def fascia(name, ys, dzs, ids, zone, part, sx=None, **kw):
    """A strip across the nose: ys per row are functions of x."""
    rows = [[(x * (sx[i] if sx else 1), y(x), fz(x) + dz) for x in FX] for i, (y, dz) in enumerate(zip(ys, dzs))]
    panels, _ = cage(rows, ids, level=2, **kw)
    for key, bm in panels.items():
        c.flip_to(bm, (0, 0, -1))
        panel(name + key, bm, zone, part, gap=.0015, thick=.045)


def edge_y(x):
    """Front edge of hood and fenders."""
    return .560 - .005 * min(1, x / .4) + (.012 * max(0, 1 - abs(x - .66) / .16)) - max(0, x - .765) * .9


def build_front(part):
    low = lambda x: .478 - .010 * (x / .8)  # noqa: E731
    # Lamp recess right under the hood edge.
    fascia("nose", (lambda x: edge_y(x) - .003, lambda x: edge_y(x) - .009, lambda x: (edge_y(x) + low(x)) / 2, lambda x: low(x) + .004, low),
           (.014, .062, .078, .062, .004), lambda i, j: "band", "trim", "body", crease_rows={1: .8, 3: .8})
    for side in (-1, 1):
        xs = [.40 + k * .030 for k in range(14)]
        strip(f"drl{side}", [(side * x, edge_y(x) - .014, fz(x) + .016) for x in xs], (0, 1, 0), .009, "head", depth=.012)
        strip(f"drl2{side}", [(side * .40, edge_y(.40) - .014, fz(.40) + .016), (side * .385, .515, fz(.39) + .018), (side * .40, .490, fz(.40) + .020)], (1, 0, 0), .009, "head", depth=.012)
        for k in range(3):
            x = .485 + k * .108
            turn = -side * (.30 + k * .17)
            at = (side * x, .513, fz(x) + .044)
            lathe(f"proj{side}{k}", [(.033, .034), (.035, .0), (.035, -.020), (.031, -.022), (.029, -.012), (.024, .008), (.0, .010)], at, "steel", axis="z", segments=24, rot=(0, turn, 0))
            lathe(f"lens{side}{k}", [(.0215, .004), (.0215, -.004), (.015, -.011), (.0, -.014)], at, "head", axis="z", segments=20, rot=(0, turn, 0))
            box(f"fence{side}{k}", (.004, .066, .040), (side * (x + .054), .510, fz(x + .054) + .046), "trim", rot=(0, turn, 0), edge=.0012, segments=1)
    lathe("nosebadge", [(.021, 0), (.021, -.008), (.015, -.010), (.015, 0)], (0, .518, fz(0) + .055), "steel", axis="z", segments=24, start=.7, sweep=5.2)

    # Bumper: a wide centre mouth, tall corner ducts.
    def ids(i, j):
        return None if (i == 2 and j in (0, 1, 3, 4)) else "shell"
    fascia("bumper", (low, lambda x: low(x) - .014, lambda x: .425 - .004 * (x / .8), lambda x: .205 + .045 * (x / .8) ** 2, lambda x: .178, lambda x: .160),
           (.002, -.014, -.026, -.036, -.034, .03), ids, "primary", part, sx=(1, 1, 1.01, 1.02, 1.02, 1.0),
           crease_cols={2: .85, 3: .85, 5: .85}, crease_rows={1: .5, 2: .9, 3: .9, 4: .75})
    box("mouth", (.84, .24, .03), (0, .315, -1.99), "rubber", part, edge=0)
    for y in (.421, .214):
        box(f"mouthwall{y}", (.84, .010, .20), (0, y, -2.10), "trim", part, edge=0)
    for k in range(34):
        box(f"radiator{k}", (.004, .19, .012), (-.40 + k * .0242, .315, -2.02), "metal", part, edge=0)
    for k in range(5):
        box(f"grille{k}", (.80, .007, .028), (0, .245 + k * .036, -2.175), "trim", part, rot=(.30, 0, 0), edge=.002, segments=1)
    for x in (-.27, 0, .27):
        box(f"grillev{x}", (.010, .185, .05), (x, .315, -2.18), "metal", part, edge=.002, segments=1)
    for side in (-1, 1):
        x = .665
        turn = -side * .52
        box(f"duct{side}", (.27, .22, .03), (side * x, .315, fz(x) + .16), "rubber", part, rot=(0, turn, 0), edge=0)
        for k in range(3):
            box(f"blade{side}{k}", (.012, .185, .075), (side * (.60 + k * .065), .315, fz(.60 + k * .065) + .01), "trim", part, rot=(0, -side * .25, side * .10), edge=.004)
        lathe(f"fog{side}", [(.021, .012), (.021, -.006), (.013, -.011), (0, -.012)], (side * .635, .262, fz(.635) - .002), "head", part, axis="z", segments=18, rot=(0, turn, 0))
        prism(f"canard{side}", [(0, 0), (side * .055, .008), (side * .050, .016), (0, .010)], .20, (side * .845, .300, -2.00), "trim", part, rot=(-.20, 0, 0), edge=.002)
        for x in (.22, .46):
            tube(f"splitstay{side}{x}", [(side * x, .138, fz(x) - .085), (side * x * .97, .215, fz(x) - .045)], .0055, "steel", part, sides=8, smooth_curve=False)
    line = [(x * 1.06, fz(x) - .115) for x in FX] + [(.925, -1.84)]
    rows = [[(x, .128, z) for x, z in line], [(x * .97, .133, z + .10) for x, z in line], [(x * .92, .136, max(z + .34, -1.86)) for x, z in line]]
    panels, _ = cage(rows, lambda i, j: "splitter", level=2)
    c.flip_to(panels["splitter"], (0, 1, 0))
    panel("splitter", panels["splitter"], "trim", part, gap=0, thick=.018, edge=.005)


# ---------- sides, vents, underbody ----------

def build_details(solid):
    for side, tag in ((-1, "L"), (1, "R")):
        # Intake behind the door, fed by the scoop in its side.
        box(f"intake{side}", (.05, .26, .46), (side * .80, .705, .55), "rubber", edge=0, rot=(0, side * -.16, 0))
        for k in range(4):
            box(f"intakeslat{side}{k}", (.075, .010, .37), (side * .862, .635 + k * .045, .55), "trim", rot=(0, side * -.16, side * .3), edge=.002, segments=1)
        louvres(solid["quarter_" + tag], side, .765, .50, 5, .15, "q")
        louvres(solid["fender_" + tag], side, .720, -1.40, 7, .13, "f")
        # Door: flush handle, lower shut line shadow, camera mirror on a stalk.
        box(f"handle{side}", (.010, .024, .15), (side * .876, .700, .18), "trim", rot=(0, side * -.06, side * .5), edge=.005)
        tube(f"mirrorarm{side}", [(side * .60, .800, -.66), (side * .74, .858, -.70), (side * .86, .885, -.70)], .013, "trim", sides=10)
        rows = [[(side * x, y, z) for x, y in outline] for z, outline in (
            (-.80, ((.86, .905), (.93, .912), (1.00, .900), (1.00, .875), (.93, .866), (.86, .875))),
            (-.74, ((.835, .930), (.93, .944), (1.030, .925), (1.030, .860), (.93, .846), (.835, .860))),
            (-.655, ((.830, .938), (.93, .950), (1.040, .930), (1.040, .856), (.93, .840), (.830, .852))))]
        for r in rows:
            r.append(r[0])
        panels, _ = cage(rows, lambda i, j: "cap", crease_rows={2: 1}, level=2, mirror=False)
        bm = panels["cap"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"mirror{side}", bm, "trim")
        box(f"mirrorglass{side}", (.170, .070, .004), (side * .936, .895, -.652), "mirror", rot=(0, side * -.10, 0), edge=.001, segments=1)
        box(f"mirrorlamp{side}", (.075, .007, .010), (side * .99, .895, -.805), "amber", rot=(0, side * -.45, 0), edge=.002, segments=1)
        # Sill.
        rows = []
        for z, x in ((-.99, .930), (-.80, .930), (-.40, .925), (.0, .925), (.40, .932), (.70, .942), (.88, .944)):
            rows.append([(side * (x - .04), .205, z), (side * (x + .006), .200, z), (side * (x + .034), .160, z), (side * (x + .030), .130, z), (side * (x - .10), .122, z)])
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .7, 2: .85, 3: .85}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        hit = c.surface_hit(solid["fender_" + tag], 0, -1.84, down=(-side, 0, 0), start=(side * 1.4, .600, 0))
        if hit:
            box(f"sidemark{side}", (.008, .014, .090), (side * (abs(hit[0].x) + .001), .600, -1.84), "amber", rot=(0, side * -.20, 0), edge=.003)

    hood = solid["hood"]
    for side in (-1, 1):
        louvres(hood, side, .385, -1.50, 7, .13, "h", "hood_stock", -.35)
        for z in (-1.98, -1.10):
            hit = c.surface_hit(hood, side * .38, z)
            if hit:
                lathe(f"hoodpin{side}{z}", [(.016, -.004), (.016, .004), (.008, .006), (.006, .014), (0, .015)], (side * .38, hit[0].z, z), "steel", "hood_stock", segments=14)

    # Underbody: flat floor between the wheels, arms and shafts come with the brakes.
    box("floor", (1.62, .03, 1.86), (0, .125, -.03), "trim", edge=.008)
    box("floorF", (1.04, .10, 1.20), (0, .175, -1.55), "rubber", edge=.01)
    box("floorR", (1.00, .30, 1.10), (0, .30, 1.55), "rubber", edge=.02)
    for side in (-1, 1):
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .55, .80), (side * .505, .45, a["z"]), "rubber", edge=0)


def louvres(target, side, x, z, count, width, tag, part="body", sweep=0.0):
    for k in range(count):
        zz = z + (k - (count - 1) / 2) * .036
        hit = c.surface_hit(target, side * x, zz)
        if not hit:
            continue
        p, n = hit
        roll = math.atan2(n.x, n.z)
        pitch = math.atan2(-n.y, n.z)
        w = width * (1 - .06 * abs(k - count / 2))
        box(f"louvre{tag}{side}{k}", (w, .007, .026), (side * x, p.z + .003, zz), "trim", part, rot=(-pitch - .28, side * sweep, -roll), edge=.0022, segments=1)
        box(f"louvrebed{tag}{side}{k}", (w * 1.02, .003, .034), (side * x, p.z + .0008, zz), "rubber", part, rot=(-pitch, side * sweep, -roll), edge=0)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.30, dash_z=-.50, dash_y=.800, seat_z=.24, floor_y=FLOOR_Y + .02, half_width=.545, back_z=.72)
    road.steering_wheel((-.30, .765, -.335), -.36)
    road.mirror_inside(1.045, -.18)
    build_cover(solid)
    HELD_CORNER.update({-1: solid["corner_L"], 1: solid["corner_R"]})
    build_tail("rearBumper_stock")
    build_wing("spoiler_stock")
    build_front("frontBumper_stock")
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .254, .190), (REAR["r"], REAR["w"], .267, .180))
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    os.makedirs(out, exist_ok=True)
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/heroDecals.json"))
    c.export_car("h7", out)


if __name__ == "__main__":
    c.main(build, export, "h7", wheels={"F": FRONT, "R": REAR})
