"""The #07: a mid-engined road car.  blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,side] [--export]

The body is one subdivision surface cut into panels, so highlights run on across the gaps.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import carlib as c  # noqa: E402
import road  # noqa: E402
from carlib import G, box, cage, lathe, panel, prism, strip, tube  # noqa: E402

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
    ([0] * 14,
     [.560, .640, .712, .772, .812, .840, .860, .880, .892, .895, .890, .880, .870, .862]),
    ([.26, .28, .30, .31, .31, .31, .31, .31, .30, .30, .30, .30, .30, .30],
     [.560, .632, .698, .752, .795, .828, .850, .872, .888, .892, .888, .878, .868, .860]),
    ([.42, .46, .49, .50, .52, .54, .55, .55, .55, .55, .55, .54, .53, .53],
     [.555, .622, .682, .735, .772, .790, .805, .840, .868, .876, .874, .867, .858, .852]),
    ([.50, .555, .59, .595, .60, .60, .60, .615, .63, .635, .635, .63, .625, .62],
     [.565, .662, .770, .822, .800, .782, .795, .848, .905, .935, .940, .930, .905, .888]),
    ([.66, .73, .775, .785, .775, .755, .752, .775, .805, .82, .825, .82, .808, .798],
     [.572, .690, .812, .862, .828, .792, .806, .866, .935, .966, .970, .955, .925, .902]),
    ([.79, .87, .925, .942, .922, .892, .888, .908, .938, .952, .957, .952, .938, .925],
     [.560, .655, .752, .792, .770, .750, .768, .815, .868, .892, .898, .888, .872, .864]),
    ([.835, .925, .972, .985, .945, .880, .855, .868, .955, .985, .996, .990, .976, .965],
     [.470, .530, .600, .640, .590, .545, .550, .575, .640, .690, .710, .715, .725, .740]),
    ([.845, .935, .975, .982, .962, .940, .935, .945, .968, .982, .990, .982, .966, .955],
     [.330, .330, .340, .360, .330, .285, .280, .300, .350, .400, .440, .480, .530, .560]),
    ([.80, .89, .935, .945, .935, .920, .915, .922, .942, .952, .957, .948, .935, .925],
     [.190, .165, .158, .155, .150, .145, .145, .148, .155, .170, .210, .290, .400, .430]),
]


def body_rows():
    rows = []
    for i, z in enumerate(Z):
        row = []
        for xs, ys in COLS:
            x = xs[i]
            back = {0: 0.30, 1: 0.20, 2: 0.06}.get(i, 0.0) * (x / 0.9) ** 2.2
            tuck = {13: 0.10, 12: 0.04}.get(i, 0.0) * (x / 0.95) ** 3
            row.append((x, ys[i], z + back - tuck))
        rows.append(row)
    return rows


def at_z(table, z):
    """Value of a per-station table at any z."""
    for k in range(len(Z) - 1):
        if z <= Z[k + 1]:
            t = max(0, (z - Z[k]) / (Z[k + 1] - Z[k]))
            return table[k] + (table[k + 1] - table[k]) * t
    return table[-1]


def body_ids(i, j):
    if 4 <= i <= 8 and j <= 1:
        return None  # cabin
    if i >= 9 and j == 0:
        return None  # engine bay
    if i >= 9 and j == 1:
        return "deck"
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
    return "haunch" if j <= 4 else "flank"


def build_body():
    panels, whole = cage(
        body_rows(), body_ids,
        crease_cols={1: lambda i: .8 if i < 4 else 0, 2: .95, 3: .88, 4: lambda i: .75 if i < 5 else .4, 5: lambda i: .92, 6: lambda i: .85 if 3 <= i < 8 else .5, 7: .7, 8: 1},
        crease_rows={8: lambda j: 0.25 if j > 2 else 0}, level=3)
    # The panels share one orientation; the hood shows whether it is the right one.
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    # A dark skin just under the panels, seen through the gaps; open where the cabin is.
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .56 and -1.02 < -f.calc_center_median().y < 1.08], context="FACES")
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
        if name in ("hood", "nosecap"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.003, edge=.004)
            continue
        if name in ("fender", "haunch", "flank", "quarter", "door"):
            road.cut_arches(bm, ARCHES)
        left, right = c.split_sides(bm)
        grey = name in ("haunch", "flank")
        solid[name + "_L"] = panel(name + "_L", left, "secondary" if grey else "primary", dents=0.005 if grey else 0.0015, seed=1, thick=.022)
        solid[name + "_R"] = panel(name + "_R", right, "primary", dents=0.0015, seed=2, thick=.022)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r - .004, .52, .925)
    return solid


# ---------- cabin ----------

ROOF = [(-1.10, .800), (-1.01, .842), (-.28, 1.112), (-.18, 1.138), (.12, 1.168), (.44, 1.146), (.52, 1.124), (1.02, .945), (1.12, .905)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.575, .565, .452, .452, .458, .448, .442, .392, .385]
    x3 = [.612, .605, .592, .592, .596, .590, .584, .480, .450]
    x4 = [.625, .622, .628, .630, .636, .632, .626, .530, .490]
    drop = [.010, .016, .036, .036, .036, .036, .036, .018, .008]
    y3 = [.782, .790, .805, .808, .816, .838, .846, .874, .876]
    y4 = [.752, .758, .770, .774, .786, .812, .820, .852, .860]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .16 if i < 2 else .08 if i == 2 else .03 if i == 3 else 0
        x1 = x2[i] - .046
        rows.append([(0, y, z), (x1 * .52, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .55, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], y3[i], z + wrap * 1.1), (x4[i], y4[i], z + wrap * 1.1)])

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
            panel("frame", bm, "trim", gap=.0012, thick=.028)
        elif name == "roof":
            # An inner skin, so the headlining shows from inside.
            lining = bm.copy()
            for v in lining.verts:
                v.co.z -= .026
            bmesh.ops.reverse_faces(lining, faces=lining.faces)
            c.new_object("lining", lining, "interior")
            panel("roof", bm, "trim", gap=.002)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.0016, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .005
            c.new_object(name, bm, "glass", part="glass")
    for side in (-1, 1):
        roof_patch(side)

    # Spine from the roof to the engine deck.
    line = [(z, roof_y(z) + .004) for z in (-.24, -.10, .12, .40, .60, .90, 1.10)] + [(1.45, .905), (1.98, .885)]
    rows = []
    for z, y in line:
        w = .040 + .014 * min(1, max(0, (z - .2) / .8))
        rows.append([(0, y + .024, z), (w * .75, y + .022, z), (w, y + .008, z), (w * 1.08, y - .04, z)])
    panels, _ = cage(rows, lambda i, j: "spine", crease_cols={1: .8, 2: .6}, level=2)
    c.flip_to(panels["spine"], (0, 1, 0))
    panel("spine", panels["spine"], "trim", gap=0, thick=.02)
    slope = math.atan2(roof_y(.56) - roof_y(.90), .34)
    for k in range(6):
        z = .60 + k * .034
        box(f"led{k}", (.034, .012, .015), (0, roof_y(z) + .029, z), "tail", rot=(slope, 0, 0), edge=.002, segments=1)
    box("ledbed", (.054, .008, .235), (0, roof_y(.685) + .0255, .685), "rubber", rot=(slope, 0, 0), edge=.002)
    prism("fin", [(-.005, 0), (.005, 0), (.003, .055), (-.003, .055)], .09, (0, 1.150, -.10), "trim", rot=(-.12, 0, 0), edge=.002)
    # Wipers and the scuttle they sit on.
    strip("scuttle", [(x, .806 - .02 * (x / .5) ** 2, -1.075 + .13 * (x / .56) ** 2) for x in (-.46, -.32, -.16, 0, .16, .32, .46)], (0, .3, 1), .07, "rubber", depth=.012, depth_dir=(0, 1, 0))
    for x0, x1 in ((-.42, .02), (.06, .46)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-1.0 + .16 * t) + .012 - .010 * abs(x0 + (x1 - x0) * t), -1.00 + .16 * t + .13 * ((x0 + (x1 - x0) * t) / .56) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .005, "rubber", sides=6)


def roof_patch(side):
    """Yellow L on the roof, laid on the curved surface."""
    roof = bpy.data.objects["roof"]
    def on(x, z):
        hit = c.surface_hit(roof, x, z)
        p = hit[0] + hit[1] * 0.0028 if hit else G(x, 1.16, z)
        return p
    for name, (xa, xb, za, zb) in {"a": (.060, .385, .26, .42), "b": (.200, .385, .02, .26)}.items():
        bm = bmesh.new()
        nx, nz = 6, 5
        grid = [[bm.verts.new(on(side * (xa + (xb - xa) * i / nx), za + (zb - za) * j / nz)) for j in range(nz + 1)] for i in range(nx + 1)]
        for i in range(nx):
            for j in range(nz):
                bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
        c.flip_to(bm, (0, 1, 0))
        c.new_object(f"roofpatch_{name}{side}", bm, "primary")


# ---------- engine deck ----------

def build_deck(solid):
    deck_y = lambda z: at_z(COLS[1][1], z)  # noqa: E731
    box("bayfloor", (.60, .02, 1.06), (0, .76, 1.62), "rubber", rot=(.03, 0, 0), edge=0)
    # The engine: block, cam covers, plenum and runners below the slats.
    box("block", (.34, .12, .62), (0, .80, 1.52), "metal", edge=.02)
    for side in (-1, 1):
        box(f"camcover{side}", (.105, .05, .60), (side * .135, .853, 1.52), "caliper", rot=(0, 0, side * -.35), edge=.014, segments=3)
        for k in range(5):
            tube(f"runner{side}{k}", [(side * .035, .865, 1.28 + k * .12), (side * .09, .885, 1.28 + k * .12), (side * .17, .845, 1.28 + k * .12)], .015, "steel", sides=8)
        rail = [(side * .286, deck_y(z) + .022, z) for z in (1.10, 1.35, 1.70, 2.12)]
        strip(f"rail{side}", rail, (1, 0, 0), .036, "trim", depth=-.10, depth_dir=(0, 1, 0))
        for k in range(12):
            z = 1.17 + k * .078
            box(f"slat{side}{k}", (.205, .007, .044), (side * .165, deck_y(z) + .012, z), "trim", rot=(-.42, 0, 0), edge=.0025, segments=1)
        prism(f"wedge{side}", [(side * .42, .86), (side * .53, .86), (side * .52, .915), (side * .45, .945)], .20, (0, 0, .88), "primary", edge=.006)

    def lay(x, z):
        hit = c.surface_hit(solid["deck_R" if x > 0 else "deck_L"], x, z)
        return hit[0].z if hit else .88
    # Right strip: hatch, fuel cap, hatch.
    box("hatchA", (.115, .008, .035), (.42, lay(.42, 1.18) + .002, 1.18), "rubber", edge=.003)
    box("hatchB", (.105, .010, .12), (.42, lay(.42, 1.86) + .002, 1.86), "rubber", edge=.008)
    y = lay(.42, 1.40)
    lathe("filler", [(.066, -.01), (.066, .006), (.058, .012), (.050, .012), (.047, .006), (.036, .006), (.034, .014), (.0, .015)], (.42, y, 1.40), "steel", segments=28)
    box("fillerbar", (.078, .014, .014), (.42, y + .017, 1.40), "trim", rot=(0, .5, 0), edge=.004)
    # Left strip: antenna and the cable bundle.
    y = lay(-.42, 1.78)
    lathe("antbase", [(.040, -.01), (.040, .008), (.026, .016), (.022, .045), (.010, .06), (.0, .062)], (-.42, y, 1.80), "rubber", segments=20)
    tube("ant1", [(-.42, y + .05, 1.80), (-.43, y + .24, 1.75), (-.45, y + .46, 1.68)], .0038, "trim", sides=6)
    y = lay(-.42, 1.35)
    path = [(-.70, .985, 1.36), (-.62, .985, 1.41), (-.55, .955, 1.46), (-.47, y + .045, 1.47), (-.41, y + .050, 1.39), (-.385, y + .050, 1.27), (-.35, y + .055, 1.17), (-.27, y + .035, 1.13)]
    for k, (dx, dy, zone) in enumerate(((0, 0, "copper"), (.016, .006, "rubber"), (-.014, .008, "rubber"), (.004, .017, "copper"))):
        tube(f"cable{k}", [(p[0] + dx * (1 if n % 2 else .7), p[1] + dy, p[2] + dx) for n, p in enumerate(path)], .0085, zone, sides=8, resolution=5)
    for p, r in ((path[2], 0), (path[4], .9), (path[5], 1.2)):
        box(f"clip{p[2]}", (.062, .048, .022), p, "trim", rot=(0, r, 0), edge=.008)
    box("plug", (.085, .040, .07), (-.722, .978, 1.345), "trim", rot=(0, -.35, .15), edge=.01)


# ---------- tail ----------

TX = [0, .18, .36, .52, .60, .67, .87, .935, .968]
TZ = [2.300, 2.300, 2.297, 2.287, 2.275, 2.262, 2.222, 2.175, 2.08]
LIP_TOP = [.857, .857, .857, .852, .868, .900, .908, .895, .872]
LIP_LOW = [.814, .814, .816, .820, .845, .874, .884, .872, .85]
BAND_LOW = [.668, .668, .668, .670, .694, .744, .758, .752, .745]
FRAME_LOW = [.640, .640, .640, .642, .660, .712, .722, .716, .712]
VENT_LOW = [.600, .600, .600, .600, .606, .640, .655, .650, .652]
SKIRT = [.520, .520, .518, .505, .490, .470, .445, .440, .440]


def tail_z(x):
    """How far back the tail is at a distance from the centre line."""
    x = abs(x)
    for a in range(len(TX) - 1):
        if x <= TX[a + 1]:
            t = (x - TX[a]) / (TX[a + 1] - TX[a])
            return TZ[a] + (TZ[a + 1] - TZ[a]) * t
    return TZ[-1]


def interp(table, x):
    x = abs(x)
    for a in range(len(TX) - 1):
        if x <= TX[a + 1]:
            t = (x - TX[a]) / (TX[a + 1] - TX[a])
            return table[a] + (table[a + 1] - table[a]) * t
    return table[-1]


def build_tail():
    def row(ys, dz):
        return [(x, y, z + dz) for x, y, z in zip(TX, ys, TZ)]

    # Yellow lip above the light band.
    lip = [row([y + .004 for y in LIP_TOP], -.09), row([y + .004 for y in LIP_TOP], -.035), row([y - .012 for y in LIP_TOP], .004), row(LIP_LOW, .0), row([y - .004 for y in LIP_LOW], -.05)]
    panels, _ = cage(lip, lambda i, j: "lipC" if j < 3 else "lipS", crease_cols={3: .8, 5: .7}, crease_rows={2: .6, 3: .85}, level=2)
    c.flip_to(panels["lipC"], (0, .4, 1))
    panel("lipC", panels["lipC"], "primary", edge=.003)
    left, right = c.split_sides(panels["lipS"])
    for bm, zone, n in ((left, "secondary", "L"), (right, "primary", "R")):
        c.flip_to(bm, (0, .4, 1))
        panel("lipS" + n, bm, zone, edge=.003)

    # Recessed black band that carries the lights.
    band = [row([y - .001 for y in LIP_LOW], -.052), row([y - .006 for y in LIP_LOW], -.050), row([(a + b) / 2 for a, b in zip(LIP_LOW, BAND_LOW)], -.046), row([y + .006 for y in BAND_LOW], -.040), row([y + .001 for y in BAND_LOW], -.006)]
    panels, _ = cage(band, lambda i, j: "band", crease_cols={3: .6, 5: .6}, crease_rows={1: .5, 3: .8}, level=2)
    c.flip_to(panels["band"], (0, 0, 1))
    panel("band", panels["band"], "accent", gap=0, thick=.01, edge=.002)

    # Yellow bumper with a vent opening in each corner.
    low = [row(BAND_LOW, -.012), row([y - .008 for y in BAND_LOW], .006), row(FRAME_LOW, .012), row(VENT_LOW, .014), row([y + .008 for y in SKIRT], .004), row(SKIRT, -.03)]

    def ids(i, j):
        if j == 5 and i == 2:
            return None
        return "bumperC" if j < 3 else "bumperS"
    panels, _ = cage(low, ids, crease_cols={3: .8, 4: .5, 5: .85, 6: .85}, crease_rows={1: .7, 2: .75, 3: .75, 4: .6}, level=2)
    for n, bm in panels.items():
        c.flip_to(bm, (0, 0, 1))
        panel(n, bm, "primary", gap=.003 if n == "bumperC" else .0035, thick=.022)
    for side in (-1, 1):
        zc, yc = tail_z(.77) - .03, .683
        turn = side * .21
        box(f"ventbox{side}", (.23, .085, .03), (side * .77, yc, zc - .035), "rubber", rot=(0, turn, side * .05), edge=0)
        for k in range(4):
            box(f"ventslat{side}{k}", (.205, .006, .034), (side * .77, yc - .026 + k * .0175, zc + .012), "trim", rot=(.35, turn, side * .05), edge=.002, segments=1)
    # Centre slot in the bumper.
    box("slot", (.32, .046, .02), (0, .603, 2.306), "rubber", edge=.006)
    for k in range(3):
        box(f"slotbar{k}", (.30, .005, .012), (0, .590 + k * .013, 2.313), "metal", edge=.0015, segments=1)

    # Light bar: one line that climbs to the lamps.
    xs = [k * .02 for k in range(27)] + [.56, .60, .64, .67]
    line = [(x, interp(LIP_LOW, x) - .018, tail_z(x) - .046) for x in xs]
    whole = [(-x, y, z) for x, y, z in reversed(line[1:])] + line
    strip("lightbar", whole, (0, 1, 0), .021, "tail", depth=.016)
    strip("lightbar_bed", [(x, y - .003, z - .002) for x, y, z in whole], (0, 1, 0), .034, "rubber", depth=.010)
    for side in (-1, 1):
        for k in range(18):
            x = .115 + k * .0232
            box(f"tick{side}{k}", (.0095, .064, .012), (side * x, .738, tail_z(x) - .036), "tail", rot=(0, 0, side * .06), edge=.0015, segments=1)
        box(f"tickbed{side}", (.430, .076, .010), (side * .312, .738, 2.250), "rubber", rot=(0, side * .02, 0), edge=.003)
        lamp(side)
    # Maker's badge: a broken ring.
    lathe("badge", [(.022, 0), (.022, .008), (.016, .010), (.016, 0)], (0, .745, 2.254), "steel", axis="z", segments=24, start=.7, sweep=5.2)
    box("badgebar", (.03, .006, .008), (.004, .745, 2.258), "steel", rot=(0, 0, .35), edge=.001, segments=1)


def lamp(side):
    """Recessed rounded rectangle: glowing outline, three bars inside, smoked cover."""
    x0, x1 = .660, .896
    turn = side * .20

    def at(x, y, dz=0.0):
        return (side * x, y, tail_z(x) - .040 + dz)
    mid = (x0 + x1) / 2
    lean = .13
    def outline(inset):
        a, b = x0 + inset, x1 - inset
        t, u = .868 - inset, .778 + inset
        r = .009
        pts = []
        for cx, cy, q in ((b - r, t - r, 0), (b - r, u + r, 1), (a + r, u + r, 2), (a + r, t - r, 3)):
            for n in range(5):
                h = (q + n / 4) * TAU / 4
                pts.append((cx + r * math.sin(h), cy + r * math.cos(h)))
        return [(x, y + (x - mid) * lean) for x, y in pts]
    loop = outline(0)
    pts = [at(x, y) for x, y in loop + loop[:1]]
    tube(f"lampring{side}", pts, .0085, "tail", sides=8, smooth_curve=False)
    inner = outline(.022)
    tube(f"lampring2{side}", [at(x, y, -.004) for x, y in inner + inner[:1]], .0028, "tail", sides=6, smooth_curve=False)
    box(f"lampbed{side}", (.232, .105, .012), (side * mid, .823, tail_z(mid) - .050), "rubber", rot=(0, turn, side * lean), edge=.004)
    for k in range(3):
        x = x0 + .052 + k * .054
        for n in range(2):
            box(f"lampbar{side}{k}{n}", (.040, .0085, .014), at(x, .831 - n * .018 + (x - mid) * lean, .002), "amber" if k == 2 else "tail", rot=(0, turn, side * lean), edge=.002, segments=1)
    box(f"marker{side}", (.012, .020, .030), (side * .962, .735, 2.13), "tail", rot=(0, side * .5, 0), edge=.003)


def build_rear(part):
    """Everything below the painted bumper: black valance, twin pipes, plate, strakes."""
    xs = [0, .20, .40, .52, .60, .635]
    rows = []
    for ys, dz in ((lambda x: interp(SKIRT, x) + .012, -.035), (lambda x: interp(SKIRT, x) - .004, -.012), (lambda x: .30 + .02 * (x / .8) ** 2, -.045), (lambda x: .215, -.02), (lambda x: .195, -.10)):
        rows.append([(x, ys(x), tail_z(x) + dz) for x in xs])
    panels, _ = cage(rows, lambda i, j: "valance", crease_cols={3: .5}, crease_rows={1: .6, 3: .85}, level=2)
    c.flip_to(panels["valance"], (0, 0, 1))
    panel("valance", panels["valance"], "trim", part, gap=0, thick=.02)
    for side in (-1, 1):
        road.tailpipe(f"pipe{side}", side * .31, .375, 2.315, .062, part)
        lathe(f"pipesurround{side}", [(.082, -.10), (.082, -.006), (.074, .002), (.068, -.004), (.068, -.10)], (side * .31, .375, 2.292), "accent", part, axis="z", segments=40)
        box(f"reflector{side}", (.11, .022, .010), (side * .50, .375, tail_z(.50) - .034), "tail", part, rot=(0, side * .18, 0), edge=.003)
        box(f"reverse{side}", (.075, .020, .010), (side * .50, .345, tail_z(.50) - .036), "reverse", part, rot=(0, side * .18, 0), edge=.003)
    # Diffuser ramp with strakes.
    rows = [[(x, y, z) for x in (0, .22, .44, .635)] for y, z in ((.120, 1.62), (.128, 1.85), (.170, 2.10), (.215, 2.27))]
    panels, _ = cage(rows, lambda i, j: "ramp", level=2)
    c.flip_to(panels["ramp"], (0, -1, 0))
    panel("ramp", panels["ramp"], "accent", part, gap=0, thick=.012, edge=.004)
    for x in (-.62, -.44, -.27, -.09, .09, .27, .44, .62):
        bm = bmesh.new()
        outline = [(1.66, .122), (1.95, .140), (2.28, .218), (2.315, .205), (2.30, .118), (2.05, .092), (1.75, .100)]
        a, b = ([bm.verts.new(G(x + dx, y, z)) for z, y in outline] for dx in (-.004, .004))
        bm.faces.new(a)
        bm.faces.new(b[::-1])
        for k in range(len(outline)):
            n = (k + 1) % len(outline)
            bm.faces.new((a[k], a[n], b[n], b[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.bevel(c.new_object(f"strake{x}", bm, "accent", part, 30), .002)
    # Plate, its lamp, rain light and tow eye.
    box("plateframe", (.36, .115, .012), (0, .425, 2.288), "metal", edge=.004)
    box("plate", (.335, .092, .006), (0, .425, 2.2955), "plate", edge=.002)
    box("platelamp", (.12, .012, .02), (0, .490, 2.300), "trim", edge=.004)
    box("rainlight", (.085, .032, .014), (0, .262, 2.292), "tail", part, edge=.004)
    lathe("tow", [(.024 + .007 * math.cos(q * TAU / 8), .007 * math.sin(q * TAU / 8)) for q in range(9)], (.48, .262, 2.310), "caliper", part, axis="z", segments=20)


def build_wing(part):
    xs = [0, .14, .28, .42, .52, .565, .585]
    y0 = [.918, .918, .918, .917, .915, .912, .902]
    zb = [2.225, 2.225, 2.222, 2.214, 2.200, 2.190, 2.180]
    rows = []
    for x, y, z in zip(xs, y0, zb):
        chord = .175 if x < .5 else .13
        rows.append([(x, y - .034, z - chord), (x, y + .004, z - chord * .85), (x, y + .008, z - chord * .4), (x, y + .012, z - .004), (x, y + .006, z + .002), (x, y - .036, z - .008), (x, y - .044, z - chord * .5), (x, y - .034, z - chord)])
    panels, _ = cage(rows, lambda i, j: "wing", crease_cols={0: 1, 1: .85, 3: .9, 4: .9, 5: .8, 7: 1}, crease_rows={5: .5}, level=2)
    bm = panels["wing"]
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("wing", bm, "trim", part)
    for side in (-1, 1):
        lathe(f"wingcap{side}", [(0, -.018), (.022, -.016), (.028, 0), (.022, .016), (0, .018)], (side * .582, .888, 2.115), "rubber", part, segments=16)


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
           (.014, .062, .078, .062, .004), lambda i, j: "band", "accent", "body", crease_rows={1: .8, 3: .8})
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
            box(f"blade{side}{k}", (.012, .185, .075), (side * (.60 + k * .065), .315, fz(.60 + k * .065) + .01), "accent", part, rot=(0, -side * .25, side * .10), edge=.004)
        lathe(f"fog{side}", [(.021, .012), (.021, -.006), (.013, -.011), (0, -.012)], (side * .635, .262, fz(.635) - .002), "head", part, axis="z", segments=18, rot=(0, turn, 0))
        prism(f"canard{side}", [(0, 0), (side * .055, .008), (side * .050, .016), (0, .010)], .20, (side * .845, .300, -2.00), "accent", part, rot=(-.20, 0, 0), edge=.002)
        for x in (.22, .46):
            tube(f"splitstay{side}{x}", [(side * x, .138, fz(x) - .085), (side * x * .97, .215, fz(x) - .045)], .0055, "steel", part, sides=8, smooth_curve=False)
    line = [(x * 1.06, fz(x) - .115) for x in FX] + [(.925, -1.84)]
    rows = [[(x, .128, z) for x, z in line], [(x * .97, .133, z + .10) for x, z in line], [(x * .92, .136, max(z + .34, -1.86)) for x, z in line]]
    panels, _ = cage(rows, lambda i, j: "splitter", level=2)
    c.flip_to(panels["splitter"], (0, 1, 0))
    panel("splitter", panels["splitter"], "accent", part, gap=0, thick=.018, edge=.005)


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
        c.new_object(f"mirror{side}", bm, "accent")
        box(f"mirrorglass{side}", (.170, .070, .004), (side * .936, .895, -.652), "mirror", rot=(0, side * -.10, 0), edge=.001, segments=1)
        box(f"mirrorlamp{side}", (.075, .007, .010), (side * .99, .895, -.805), "amber", rot=(0, side * -.45, 0), edge=.002, segments=1)
        # Sill.
        rows = []
        for z, x in ((-.99, .930), (-.80, .930), (-.40, .925), (.0, .925), (.40, .932), (.70, .942), (.88, .944)):
            rows.append([(side * (x - .04), .205, z), (side * (x + .006), .200, z), (side * (x + .034), .160, z), (side * (x + .030), .130, z), (side * (x - .10), .122, z)])
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .7, 2: .85, 3: .85}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "accent", "sideSkirts_stock", gap=0, thick=.01)
        box(f"sidemark{side}", (.010, .014, .10), (side * .978, .600, -1.90), "amber", rot=(0, side * .10, 0), edge=.003)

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

    # Rivets on the replacement haunch and along the joints that are bolted.
    spots = []

    def add(target, points):
        for x, z in points:
            hit = c.surface_hit(target, x, z)
            if hit and hit[1].z > .1:
                spots.append(hit)
    for side, tag in ((-1, "L"), (1, "R")):
        add(solid["haunch_" + tag], [(side * .60, z) for z in (.84, 1.0, 1.18, 1.36, 1.54, 1.72, 1.90, 2.08)])
        add(solid["haunch_" + tag], [(side * x, .80) for x in (.66, .76, .86)] + [(side * x, 2.09) for x in (.67, .77, .87)])
        add(solid["fender_" + tag], [(side * .565, z) for z in (-1.75, -1.5, -1.25, -1.0)])
        add(solid["deck_" + tag], [(side * .325, z) for z in (1.10, 1.5, 1.98)] + [(side * .505, z) for z in (1.12, 1.55, 1.98)])
    c.rivets("rivets", spots, radius=.006)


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
    build_deck(solid)
    build_tail()
    build_wing("spoiler_stock")
    build_rear("rearBumper_stock")
    build_front("frontBumper_stock")
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .254, .190), (REAR["r"], REAR["w"], .267, .180))
    c.link_all()
    c.report()


def paint_decals():
    """Patches that follow the panels. Cells are in src/vehicles/heroDecals.json; the game draws the atlas."""
    with open(os.path.join(HERE, "../../src/vehicles/heroDecals.json"), encoding="utf8") as f:
        layout = json.load(f)
    size = layout["size"]
    painted = [ob for ob in bpy.data.objects if ob.type == "MESH" and ob.get("part", "glass") != "glass" and ob.data.materials and ob.data.materials[0].name in ("primary", "secondary", "accent", "trim", "plate")]
    groups = {}
    for d in layout["placements"]:
        part = d.get("part", "body")
        for name in ("hood_stock", "hood_vented", "hood_scoop") if part == "hood_stock" else (part,):
            groups.setdefault(name, []).append(d)
    for part, items in groups.items():
        bm = bmesh.new()
        for ob in painted:
            if ob["part"] in ("body", part):
                bm.from_mesh(ob.data)
        tree = BVHTree.FromBMesh(bm)
        bm.free()
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        for d in items:
            x0, y0, w, h = layout["cells"][d["cell"]]
            at, right, up = Vector(d["at"]), Vector(d["right"]).normalized(), Vector(d["up"]).normalized()
            into = -right.cross(up)
            sx, sy = d["size"]
            nx, ny = max(2, round(sx / .025)), max(2, round(sy / .025))
            grid = []
            for i in range(nx + 1):
                line = []
                for j in range(ny + 1):
                    p = at + right * (i / nx - .5) * sx + up * (j / ny - .5) * sy
                    point, normal, _, _ = tree.ray_cast(G(*(p - into * .15)), G(*into), .4)
                    line.append((bm.verts.new(point + normal * .0014), i / nx, j / ny) if point else None)
                grid.append(line)
            for i in range(nx):
                for j in range(ny):
                    quad = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
                    if None in quad:
                        continue
                    if max((a[0].co - b[0].co).length for a in quad for b in quad) > .07:
                        continue  # spans a gap or a step
                    f = bm.faces.new([q[0] for q in quad])
                    for loop, q in zip(f.loops, quad):
                        loop[uv].uv = ((x0 + q[1] * w) / size, 1 - (y0 + (1 - q[2]) * h) / size)
        ob = c.new_object("decals", bm, "accent", "decal_" + part, 60)
        bpy.context.scene.collection.objects.link(ob)
        c.HELD.remove(ob)


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    os.makedirs(out, exist_ok=True)
    paint_decals()
    c.export_car("h7", out)


if __name__ == "__main__":
    c.main(build, export, "h7", wheels={"F": FRONT, "R": REAR})
