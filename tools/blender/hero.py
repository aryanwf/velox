"""The #07 hero car.  blender --background --factory-startup --python tools/blender/hero.py -- [--views chase,side] [--export]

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
import parts  # noqa: E402
from carlib import G, box, cage, lathe, mirrored, panel, prism, strip, tube  # noqa: E402

TAU = math.tau
THRUSTER = (0.31, 0.43, 2.3)
POD = (0.76, 0.38, 1.77)
FRONT_POD_X = 0.69


def both(ob):
    return ob, mirrored(ob)


# ---------- body ----------

Z = [-2.24, -2.08, -1.75, -1.35, -0.95, -0.55, -0.10, 0.35, 0.80, 1.10, 1.45, 1.80, 2.08, 2.20]
# One line per column, from the centre line out and down to the sill: x and y at each station.
COLS = [
    ([0] * 14,
     [.505, .590, .692, .764, .815, .84, .87, .90, .92, .915, .905, .89, .875, .865]),
    ([.24, .26, .28, .29, .30, .30, .30, .30, .30, .30, .30, .30, .30, .30],
     [.505, .572, .660, .730, .785, .835, .865, .895, .918, .912, .902, .888, .873, .862]),
    ([.42, .45, .47, .48, .49, .50, .50, .51, .52, .53, .53, .53, .53, .53],
     [.500, .565, .650, .720, .775, .825, .855, .885, .908, .902, .892, .880, .865, .853]),
    ([.48, .53, .56, .57, .57, .555, .55, .575, .605, .615, .62, .62, .62, .62],
     [.510, .625, .805, .895, .902, .880, .882, .922, .985, 1.005, 1.0, .980, .940, .912]),
    ([.64, .70, .74, .74, .71, .66, .665, .73, .785, .80, .805, .805, .80, .795],
     [.515, .660, .860, .938, .930, .900, .898, .944, 1.015, 1.035, 1.025, .998, .955, .925]),
    ([.76, .84, .895, .898, .868, .835, .832, .876, .930, .95, .952, .945, .935, .925],
     [.500, .620, .790, .850, .846, .838, .840, .866, .902, .924, .928, .918, .902, .890]),
    ([.80, .895, .955, .950, .895, .838, .795, .800, .955, .99, 1.0, .995, .98, .965],
     [.465, .540, .645, .672, .650, .622, .612, .632, .690, .715, .730, .740, .755, .765]),
    ([.785, .885, .945, .945, .910, .872, .868, .912, .962, .972, .975, .97, .955, .945],
     [.430, .455, .500, .470, .420, .410, .410, .418, .480, .575, .600, .605, .625, .650]),
    ([.75, .845, .905, .90, .82, .745, .765, .865, .915, .93, .935, .93, .92, .91],
     [.400, .425, .472, .425, .352, .345, .345, .348, .410, .550, .580, .585, .600, .625]),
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


def body_ids(i, j):
    if i >= 8 and j == 0:
        return None  # engine bay
    if i >= 8 and j == 1:
        return "deck"
    if i == 0 and j <= 1:
        return "nosecap"
    if i <= 3 and j <= 1:
        return "hood"
    if i <= 4 and j >= 2:
        return "fender"
    if j <= 1:
        return "cowl"
    if i <= 6:
        return "door"
    if i == 7:
        return None if j == 5 else "quarter"
    return "haunch" if j <= 4 else "flank"


def build_body():
    rows = body_rows()
    panels, whole = cage(
        rows, body_ids,
        crease_cols={1: lambda i: 0.8 if i < 4 else 0, 2: 0.95, 3: 0.88, 4: lambda i: 0.75 if i < 5 else 0.4, 5: lambda i: 0.94 if i >= 3 else 0.7, 6: lambda i: 0.6 if i >= 7 else 0.88 if i >= 3 else 0.4, 7: 0.94},
        crease_rows={8: lambda j: 0.25 if j > 2 else 0},
    )
    # A dark skin just under the panels, seen through the gaps.
    skin = whole
    skin.normal_update()
    for v in skin.verts:
        v.co -= v.normal * 0.016
    skin_ob = c.new_object("skin", skin, "trim")
    dec = skin_ob.modifiers.new("dec", "DECIMATE")
    dec.ratio = 0.12
    c.apply_modifiers(skin_ob)

    # The panels share one orientation; the hood shows whether it is the right one.
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    solid = {}
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name == "hood":
            for option in ("vented", "scoop"):
                panel("hood_" + option, bm.copy(), "primary", part="hood_" + option, gap=.0055, edge=.004)
        if name in ("hood", "cowl", "nosecap"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.0055, edge=.004)
            continue
        left, right = c.split_sides(bm)
        grey = name in ("haunch", "flank")
        solid[name + "_L"] = panel(name + "_L", left, "secondary" if grey else "primary", dents=0.012 if grey else 0.004, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", dents=0.004, seed=2)
    return solid


# ---------- cabin ----------

def build_cabin():
    # z and height of the centre line, then x of each column and its drop below the centre.
    st = [(-1.12, .800), (-1.04, .845), (-.50, 1.268), (-.42, 1.305), (-.16, 1.338), (.10, 1.300), (.17, 1.268), (.86, .985), (.96, .935)]
    x1 = [.36, .36, .295, .295, .30, .30, .30, .325, .325]
    x2 = [.44, .435, .355, .355, .362, .362, .362, .372, .372]
    x3 = [.475, .47, .44, .445, .46, .455, .45, .40, .392]
    x4 = [.49, .49, .505, .515, .525, .515, .505, .425, .405]
    y1 = [0, -.002, -.012, -.012, -.012, -.012, -.012, -.004, 0]
    y2 = [-.012, -.02, -.045, -.045, -.045, -.045, -.045, -.02, -.01]
    y3 = [.795, .82, .905, .908, .912, .914, .915, .912, .905]
    y4 = [.77, .775, .80, .82, .85, .86, .87, .885, .885]
    rows = []
    for i, (z, y) in enumerate(st):
        wrap = 0.10 if i < 2 else 0.05 if i == 2 else 0
        rows.append([
            (0, y, z),
            (x1[i] * .5, y + y1[i] * .3, z + wrap * .2),
            (x1[i], y + y1[i], z + wrap),
            (x2[i], y + y2[i], z + wrap * 1.5),
            (x3[i], y3[i], z + wrap * 1.8),
            (x4[i], y4[i], z + wrap * 1.8),
        ])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 6 and j <= 1:
            return "rearglass"
        if j == 3 and i in (2, 3, 4):
            return "sideglass"
        if i in (3, 4) and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={3: 0.55, 4: 0.5, 2: 0.3}, crease_rows={1: .8, 2: .6, 3: .3, 5: .55, 6: .5, 7: .8})
    for name, bm in panels.items():
        c.flip_to(bm, (0, 1, 0.0))
        if name == "frame":
            panel("frame", bm, "trim", gap=0.0015, thick=0.03)
        elif name == "roof":
            panel("roof", bm, "trim", gap=0.002)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=0.002, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * 0.006
            c.new_object(name, bm, "glass", part="glass")

    # Roof patches: an L each side of the spine.
    for side in (-1, 1):
        roof_patch(side)

    # Spine from the windscreen to the engine deck.
    spine = [(-.50, 1.285), (-.30, 1.352), (-.05, 1.352), (.14, 1.318), (.45, 1.185), (.80, 1.045), (.98, .985), (1.5, .955), (1.98, .925)]
    rows = []
    for k, (z, y) in enumerate(spine):
        w = 0.045 + 0.012 * min(1, max(0, (z - .1) / .8))
        rows.append([(0, y + .03, z), (w * .75, y + .028, z), (w, y + .012, z), (w * 1.08, y - .05, z)])
    panels, _ = cage(rows, lambda i, j: "spine", crease_cols={1: .8, 2: .6}, level=2)
    c.flip_to(panels["spine"], (0, 1, 0))
    panel("spine", panels["spine"], "trim", gap=0, thick=0.02)
    for k in range(6):
        t = 0.34 + k * 0.038
        y = 1.185 + (0.45 - t) * 0.43
        box(f"led{k}", (.036, .012, .017), (0, y + .034, t), "tail", rot=(0.40, 0, 0), edge=0.002, segments=1)
    box("ledbed", (.056, .008, .26), (0, 1.187 + .0305, .435), "rubber", rot=(0.40, 0, 0), edge=.002)
    # Fin and roof scoop.
    prism("fin", [(-.006, 0), (.006, 0), (.004, .11), (-.004, .11)], .10, (0, 1.36, -.36), "trim", rot=(-0.12, 0, 0), edge=.002)
    box("roofbox", (.17, .03, .15), (0, 1.35, -.24), "trim", rot=(-0.05, 0, 0), edge=.008)

    # Interior.
    box("tub", (.86, .10, 1.7), (0, .74, -.2), "interior", edge=.02)
    box("dash", (.74, .11, .24), (0, .84, -.70), "interior", rot=(.25, 0, 0), edge=.03)
    box("screenA", (.24, .07, .006), (-.2, .915, -.585), "screen", rot=(-.35, 0, 0), edge=.002)
    box("screenB", (.13, .05, .006), (.03, .91, -.585), "screen", rot=(-.35, 0, 0), edge=.002)
    for x in (-.2, .2):
        box(f"seat{x}", (.30, .12, .42), (x, .83, -.22), "interior", edge=.035, segments=3)
        box(f"back{x}", (.30, .42, .10), (x, 1.02, .06), "interior", rot=(.30, 0, 0), edge=.035, segments=3)
        box(f"head{x}", (.17, .10, .07), (x, 1.215, .13), "interior", rot=(.25, 0, 0), edge=.025, segments=3)
        for d in (-.075, .075):
            strip(f"belt{x}{d}", [(x + d, 1.17, .05), (x + d, 1.02, .003), (x + d, .87, -.03)], (1, 0, 0), .035, "copper", depth_dir=(0, 0, -1))
    lathe("wheel", [(.10 + .012 * math.cos(a * TAU / 8), .012 * math.sin(a * TAU / 8)) for a in range(9)], (-.2, .955, -.50), "rubber", axis="z", segments=20, rot=(-.4, 0, 0))
    tube("cage1", [(-.29, .85, .24), (-.28, 1.16, .20), (0, 1.235, .18), (.28, 1.16, .20), (.29, .85, .24)], .016, "metal", sides=8)


def roof_patch(side):
    """Yellow L on the roof, laid on the curved surface."""
    roof = bpy.data.objects["roof"]
    def on(x, z):
        hit = c.surface_hit(roof, x, z)
        p = hit[0] + hit[1] * 0.0028 if hit else G(x, 1.32, z)
        return p
    for name, (xa, xb, za, zb) in {"a": (.066, .285, -.02, .083), "b": (.165, .285, -.20, -.02)}.items():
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
    # Bay walls and floor.
    box("bayfloor", (.60, .02, 1.36), (0, .80, 1.51), "rubber", rot=(.035, 0, 0), edge=0)
    for side in (-1, 1):
        rail = [(side * .286, .945, .86), (side * .286, .935, 1.2), (side * .286, .915, 1.7), (side * .286, .888, 2.12)]
        strip(f"rail{side}", rail, (1, 0, 0), .036, "trim", depth=-.10, depth_dir=(0, 1, 0))
        tube(f"railtube{side}", [(p[0] - side * .004, p[1] + .004, p[2]) for p in rail], .012, "metal", sides=8)
        # Louvres: tilted slats with a lip.
        for k in range(17):
            z = .985 + k * .064
            y = .928 - (z - .98) * .045
            box(f"slat{side}{k}", (.205, .007, .05), (side * .165, y, z), "trim", rot=(-.42, 0, 0), edge=.0025, segments=1)
        # Heat exchanger core and pipes below the slats.
        for k in range(5):
            tube(f"core{side}{k}", [(side * (.085 + k * .038), .862, .98), (side * (.085 + k * .038), .815, 2.05)], .010, "metal", sides=6, smooth_curve=False)
        for k in range(3):
            box(f"brace{side}{k}", (.215, .014, .018), (side * .165, .938 - (k * .36 + .19) * .045, 1.17 + k * .36), "metal", edge=.003)
        # Yellow wedge between the glass and the haunch.
        prism(f"wedge{side}", [(side * .40, .88), (side * .50, .88), (side * .485, .965), (side * .42, 1.01)], .20, (0, 0, .66), "primary", edge=.006)
    box("engineplate", (.10, .012, .30), (0, .905, 1.62), "metal", edge=.003)

    # Right strip: hatch, filler cap, hatch.
    def lay(x, z):
        hit = c.surface_hit(solid["deck_R"], x, z) or c.surface_hit(solid["deck_L"], x, z)
        return hit[0].z if hit else .9
    box("hatchA", (.115, .008, .035), (.415, lay(.415, 1.06) + .002, 1.06), "rubber", edge=.003)
    box("hatchB", (.105, .010, .12), (.42, lay(.42, 1.83) + .002, 1.83), "rubber", edge=.008)
    y = lay(.415, 1.33)
    lathe("filler", [(.066, -.01), (.066, .006), (.058, .012), (.050, .012), (.047, .006), (.036, .006), (.034, .014), (.0, .015)], (.415, y, 1.33), "metal", segments=28)
    box("fillerbar", (.078, .014, .014), (.415, y + .017, 1.33), "trim", rot=(0, .5, 0), edge=.004)
    for k in range(5):
        a = k * TAU / 5
        lathe(f"fbolt{k}", [(.0055, 0), (.0055, .016), (0, .017)], (.415 + .054 * math.sin(a), y, 1.33 + .054 * math.cos(a)), "steel", segments=6)

    # Left strip: antennas and the cable bundle.
    y = lay(-.42, 1.70)
    lathe("antbase", [(.045, -.01), (.045, .008), (.030, .016), (.026, .05), (.012, .07), (.0, .072)], (-.42, y, 1.72), "rubber", segments=20)
    box("antfoot", (.05, .05, .09), (-.42, y + .02, 1.64), "rubber", edge=.012, taper=(.6, .7))
    tube("ant1", [(-.42, y + .06, 1.72), (-.435, y + .33, 1.66), (-.465, y + .66, 1.56)], .0042, "trim", sides=6)
    tube("ant2", [(-.405, y + .03, 1.64), (-.41, y + .20, 1.60), (-.42, y + .38, 1.54)], .0035, "trim", sides=6)
    y = lay(-.42, 1.2)
    path = [(-.70, 1.03, 1.20), (-.62, 1.035, 1.25), (-.55, 1.0, 1.31), (-.47, y + .05, 1.32), (-.41, y + .055, 1.24), (-.385, y + .06, 1.10), (-.35, y + .07, .98), (-.26, y + .05, .94)]
    for k, (dx, dy, zone) in enumerate(((0, 0, "copper"), (.017, .006, "rubber"), (-.015, .008, "rubber"), (.004, .019, "copper"), (.002, -.013, "metal"))):
        tube(f"cable{k}", [(p[0] + dx * (1 if n % 2 else .7), p[1] + dy, p[2] + dx) for n, p in enumerate(path)], .0095, zone, sides=8, resolution=5)
    for p, r in ((path[2], 0), (path[4], .9), (path[5], 1.2)):
        box(f"clip{p[2]}", (.07, .055, .024), p, "trim", rot=(0, r, 0), edge=.008)
    box("plug", (.095, .045, .075), (-.725, 1.022, 1.185), "trim", rot=(0, -.35, .15), edge=.01)
    box("plugband", (.02, .05, .082), (-.69, 1.026, 1.197), "steel", rot=(0, -.35, .15), edge=.004)


# ---------- tail ----------

TX = [0, .18, .36, .52, .60, .67, .87, .935, .968]
TZ = [2.300, 2.300, 2.297, 2.287, 2.275, 2.262, 2.222, 2.175, 2.08]
LIP_TOP = [.857, .857, .857, .852, .868, .900, .908, .895, .872]
LIP_LOW = [.814, .814, .816, .820, .845, .874, .884, .872, .85]
BAND_LOW = [.668, .668, .668, .670, .694, .744, .758, .752, .745]
FRAME_LOW = [.640, .640, .640, .642, .660, .712, .722, .716, .712]
VENT_LOW = [.600, .600, .600, .600, .606, .640, .655, .650, .652]
SKIRT = [.562, .562, .562, .558, .556, .582, .608, .612, .622]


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


# ---------- lower tail ----------

def build_thrusters(part):
    for side in (-1, 1):
        x, y, z = side * THRUSTER[0], THRUSTER[1], THRUSTER[2]
        o = (x, y, z)
        lathe(f"shroud{side}", [(.118, -.44), (.140, -.36), (.150, -.20), (.153, -.06), (.156, -.035), (.156, .0), (.150, .012), (.139, .014), (.132, .006), (.128, -.02), (.120, -.12), (.112, -.23)], o, "metal", part, axis="z", segments=56)
        lathe(f"collar{side}", [(.158, -.10), (.166, -.095), (.166, -.065), (.158, -.06)], o, "trim", part, axis="z", segments=48)
        lathe(f"liner{side}", [(.128, -.03), (.121, -.032), (.121, -.05), (.128, -.052)], o, "steel", part, axis="z", segments=48)
        lathe(f"hub{side}", [(.0, -.055), (.012, -.062), (.030, -.10), (.040, -.15), (.040, -.24)], o, "steel", part, axis="z", segments=24)
        lathe(f"heat{side}", [(.112, -.23), (.0, -.235)], o, "rubber", part, axis="z", segments=24)
        # Fan blades with twist.
        bm = bmesh.new()
        n = 17
        for k in range(n):
            a = k * TAU / n
            grid = []
            for r, twist, chord in ((.036, .55, .05), (.075, .85, .056), (.1185, 1.12, .060)):
                line = []
                for s in (-.5, .5):
                    da = s * chord * math.sin(twist) / r
                    dz = s * chord * math.cos(twist) * (1 if side > 0 else 1)
                    line.append(bm.verts.new(G(r * math.sin(a + da), -r * math.cos(a + da), -.165 + dz)))
                grid.append(line)
            for p, q in zip(grid, grid[1:]):
                f = bm.faces.new((p[0], p[1], q[1], q[0]))
        geom = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.003)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.place(bm, o)
        fan = c.new_object(f"fan{side}", bm, "steel", part, 30)
        # Only the lower arc glows.
        sweep = 2.5
        prof = [(.1265 + .0062 * math.cos(q * TAU / 8), -.012 + .0062 * math.sin(q * TAU / 8)) for q in range(9)]
        lathe(f"arc{side}", prof, o, "glow", part, axis="z", segments=40, start=-sweep / 2, sweep=sweep)
        for k, (a, r) in enumerate(((-.5, .06), (-.2, .078), (.1, .055), (.35, .085), (.62, .07), (-.8, .09))):
            box(f"spark{side}{k}", (.0035, .012, .003), (x + r * math.sin(a), y - r * math.cos(a), z - .115), "glow", part, rot=(0, 0, a * 1.2), edge=0)
        # Cooling ribs, clamp bolts and a feed pipe.
        for k in range(20):
            a = k * TAU / 20
            box(f"rib{side}{k}", (.008, .010, .11), (x + .154 * math.sin(a), y - .154 * math.cos(a), z - .17), "metal", part, rot=(0, 0, a), edge=.002, segments=1)
        for k in range(8):
            a = (k + .5) * TAU / 8
            box(f"tbolt{side}{k}", (.013, .008, .013), (x + .167 * math.sin(a), y - .167 * math.cos(a), z - .08), "steel", part, rot=(0, 0, a), edge=.002, segments=1)
        tube(f"feed{side}", [(x - side * .06, y + .13, z - .16), (x - side * .13, y + .15, z - .12), (x - side * .16, y + .06, z - .10), (x - side * .15, y - .06, z - .18)], .010, "copper", part, sides=8)


def build_tail_core():
    """Behind every diffuser: bulkhead, brackets, plate, gearbox."""
    part = "body"
    # Rear bulkhead between and around the nozzles.
    box("bulkhead", (1.02, .20, .10), (0, .475, 2.10), "trim", part, edge=.01)
    box("bulkhead2", (1.00, .10, .16), (0, .345, 2.06), "trim", part, edge=.012)
    for side in (-1, 1):
        # Rusty brackets.
        tube(f"bracket{side}", [(side * .525, .56, 2.24), (side * .53, .50, 2.27), (side * .525, .40, 2.27), (side * .50, .315, 2.24)], .014, "rust", part, sides=8)
        box(f"bracketfoot{side}", (.05, .012, .07), (side * .50, .308, 2.22), "rust", part, edge=.003)
        box(f"side{side}", (.014, .24, .20), (side * .515, .43, 2.15), "trim", part, edge=.004)
        tube(f"stay{side}", [(side * .47, .54, 2.18), (side * .475, .32, 2.25)], .007, "steel", part, sides=6, smooth_curve=False)
    # Plate with frame and lamp.
    box("plateframe", (.205, .112, .012), (0, .475, 2.262), "metal", part, rot=(-.10, 0, 0), edge=.004)
    box("plate", (.185, .092, .006), (0, .4755, 2.2695), "plate", part, rot=(-.10, 0, 0), edge=.002)
    box("platelamp", (.10, .012, .02), (0, .543, 2.275), "trim", part, edge=.004)
    # Gearbox lump, hook and pipes under the plate.
    box("gear", (.12, .085, .12), (0, .365, 2.20), "metal", part, edge=.018, segments=3)
    lathe("gearcap", [(.036, 0), (.036, .015), (.026, .022), (0, .022)], (0, .365, 2.262), "steel", part, axis="z", segments=18)
    tube("hook", [(.10, .29, 2.26), (.10, .245, 2.32), (.19, .245, 2.32), (.19, .29, 2.26)], .009, "rust", part, sides=8, smooth_curve=False)
    for x in (-.105, .105):
        tube(f"pipe{x}", [(x, .54, 2.15), (x * 1.05, .47, 2.21), (x * .9, .38, 2.20), (x * .6, .33, 2.17)], .009, "metal", part, sides=8)


def build_diffuser(part):
    # Tray with fins.
    prism("tray", [(-.53, .285), (.53, .285), (.53, .300), (-.53, .300)], .55, (0, 0, 1.76), "trim", part, rot=(0, 0, 0), edge=.003)
    for x in (-.50, -.43, -.15, .0, .15, .43, .50):
        prism(f"fin{x}", [(-.004, 0), (.004, 0), (.003, -.105 if abs(x) > .2 else -.07), (-.003, -.105 if abs(x) > .2 else -.07)], .30, (x, .29, 2.02), "trim", part, edge=.0015)


def build_pod(name, x, y, z, rear, part):
    side = 1 if x > 0 else -1
    o = (x, y, z)
    r = .25
    lathe(name + "drum", [(.05, .085), (.17, .085), (.205, .078), (.222, .062), (.226, .030)], o, "metal", part, segments=44)
    lathe(name + "lower", [(.226, -.022), (.246, -.026), (.250, -.040), (.248, -.058), (.232, -.074), (.215, -.078)], o, "rubber", part, segments=48)
    lathe(name + "core", [(.222, .034), (.222, -.03)], o, "rubber", part, segments=40)
    lathe(name + "rim", [(.226, .034), (.246, .032), (.251, .026), (.246, .020), (.226, .018)], o, "metal", part, segments=48)
    lathe(name + "under", [(.215, -.078), (.205, -.070), (.150, -.070), (.140, -.078), (.06, -.080), (.0, -.080)], o, "metal", part, segments=40)
    count = 44
    for k in range(count):
        a = k * TAU / count
        box(f"{name}fin{k}", (.0055, .058, .020), (x + .236 * math.sin(a), y + .052, z + .236 * math.cos(a)), "metal", part, rot=(0, a, 0), edge=0)
    # Dashes on the rim and a segmented ring underneath, which is what the wet road reflects.
    dashes = 22
    for k in range(dashes):
        a0 = (k + .12) * TAU / dashes
        lathe(f"{name}dash{k}", [(.236, -.001), (.2445, -.001), (.2445, -.021), (.236, -.021)], o, "glow", part, segments=3, start=a0, sweep=TAU / dashes * .74, smooth=20)
    for k in range(12):
        lathe(f"{name}ring{k}", [(.156, -.0725), (.198, -.0725)], o, "glow", part, segments=4, start=(k + .1) * TAU / 12, sweep=TAU / 12 * .8, smooth=0)
    # Strut to the body.
    tube(name + "strut", [(x - side * .05, y + .07, z), (x - side * .10, y + .16, z - .02), (x - side * .22, y + .20, z - .04)], .030, "metal", part, sides=10)
    lathe(name + "joint", [(.055, .08), (.055, .11), (.040, .12), (.0, .12)], o, "steel", part, segments=20)
    tube(name + "hose", [(x - side * .02, y + .10, z + .06), (x - side * .10, y + .19, z + .10), (x - side * .24, y + .16, z + .08)], .010, "copper", part, sides=8)
    # Painted cap over the outer rear quarter, with a mud flap.
    if rear:
        start, sweep = (.62, 1.30) if side > 0 else (-.62 - 1.30, 1.30)
        cap = lathe(name + "cap", [(.175, .118), (.235, .112), (.262, .094), (.272, .060), (.273, -.004)], o, "primary", part, segments=16, start=start, sweep=sweep)
        s = cap.modifiers.new("solid", "SOLIDIFY")
        s.thickness = .012
        s.offset = -1
        c.apply_modifiers(cap)
        c.bevel(cap, .003)
        lathe(name + "flap", [(.268, .0), (.274, -.05), (.280, -.135)], o, "rubber", part, segments=8, start=side * .66 if side > 0 else -.66 - .80, sweep=.80)
        flap = c.bpy.data.objects[name + "flap"]
        s = flap.modifiers.new("solid", "SOLIDIFY")
        s.thickness = .006
        c.apply_modifiers(flap)
        for k in range(3):
            b = side * (.78 + k * .27)
            box(f"{name}capbolt{k}", (.014, .014, .007), (x + .272 * math.sin(b), y + .018, z + .272 * math.cos(b)), "metal", part, rot=(0, b, 0), edge=.002, segments=1)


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

FX = [0, .20, .40, .56, .68, .765, .80]
FZ = [-2.262, -2.255, -2.215, -2.155, -2.085, -2.00, -1.93]
LAMP_LOW = [.438, .438, .430, .426, .426, .424, .42]
F_TOP = [.500, .500, .496, .500, .507, .492, .47]


def fz(x):
    x = abs(x)
    for a in range(len(FX) - 1):
        if x <= FX[a + 1]:
            t = (x - FX[a]) / (FX[a + 1] - FX[a])
            return FZ[a] + (FZ[a + 1] - FZ[a]) * t
    return FZ[-1]


def build_nose():
    def row(ys, dz, sx=1.0):
        return [(x * sx, y, z + dz) for x, y, z in zip(FX, ys, FZ)]
    lamp_low = LAMP_LOW
    # Black light band under the hood edge.
    band = [row([y - .002 for y in F_TOP], .02), row([y - .008 for y in F_TOP], .060), row([(a + b) / 2 for a, b in zip(F_TOP, lamp_low)], .075), row([y + .004 for y in lamp_low], .060), row(lamp_low, .004)]
    panels, _ = cage(band, lambda i, j: "nose", crease_rows={1: .8, 3: .8}, level=2)
    c.flip_to(panels["nose"], (0, 0, -1))
    panel("nose", panels["nose"], "accent", gap=0, thick=.01, edge=.002)

    for side in (-1, 1):
        xs = [.27 + k * .036 for k in range(14)]
        strip(f"drl{side}", [(side * x, .486 + .006 * (x - .3), fz(x) + .016) for x in xs], (0, 1, 0), .008, "head", depth=.012)
        strip(f"brow{side}", [(side * x, .4925 + .006 * (x - .3), fz(x) + .004) for x in xs], (0, 1, 0), .005, "trim", depth=.05)
        for k in range(4):
            x = .43 + k * .083
            turn = -side * (.32 + k * .13)
            at = (side * x, .456 - k * .002, fz(x) + .040)
            lathe(f"proj{side}{k}", [(.029, .030), (.031, .0), (.031, -.018), (.0275, -.020), (.0255, -.012), (.021, .008), (.0, .010)], at, "metal", axis="z", segments=20, rot=(0, turn, 0))
            lathe(f"lens{side}{k}", [(.0165, .004), (.0165, -.004), (.011, -.010), (.0, -.012)], at, "head", axis="z", segments=16, rot=(0, turn, 0))
            box(f"fence{side}{k}", (.004, .056, .040), (side * (x + .042), .457, fz(x + .042) + .046), "trim", rot=(0, turn, 0), edge=.0012, segments=1)
    lathe("nosebadge", [(.020, 0), (.020, -.008), (.014, -.010), (.014, 0)], (0, .465, -2.200), "steel", axis="z", segments=24, start=.7, sweep=5.2)


def build_front(option):
    """Painted corners and an intake mouth. What hangs below and in front depends on the option."""
    part = "frontBumper_" + option

    def row(ys, dz, sx=1.0):
        return [(x * sx, y, z + dz) for x, y, z in zip(FX, ys, FZ)]
    lamp_low = LAMP_LOW
    low1 = [y - .012 for y in lamp_low]
    rows = [row(lamp_low, .004), row(low1, -.022), row([.396, .396, .396, .392, .390, .388, .386], -.058, 1.03), row([.304, .304, .304, .306, .312, .322, .332], -.044, 1.04), row([.280, .280, .280, .282, .288, .298, .308], .0, 1.03)]

    def ids(i, j):
        if i == 2 and j in (0, 1, 3, 4):
            return None
        return "fbumper"
    panels, _ = cage(rows, ids, crease_cols={2: .8, 3: .8, 4: .8}, crease_rows={1: .6, 2: .85, 3: .85}, level=2)
    c.flip_to(panels["fbumper"], (0, 0, -1))
    panel("fbumper", panels["fbumper"], "primary", part, thick=.06)
    box("mouth", (.92, .13, .04), (0, .35, -1.98), "rubber", part, edge=0)
    box("mouthtop", (.92, .010, .20), (0, .402, -2.09), "trim", part, edge=0)
    box("mouthlow", (.92, .010, .20), (0, .296, -2.09), "trim", part, edge=0)
    for k in range(30):
        box(f"radiator{k}", (.004, .096, .012), (-.42 + k * .029, .35, -2.035), "metal", part, edge=0)
    for k in range(4):
        box(f"grille{k}", (.80, .007, .026), (0, .318 + k * .021, -2.165), "trim", part, rot=(.30, 0, 0), edge=.002, segments=1)
    for x in (-.27, 0, .27):
        box(f"grillev{x}", (.010, .092, .05), (x, .35, -2.17), "metal", part, edge=.002, segments=1)
    for side in (-1, 1):
        box(f"mouthS{side}", (.30, .13, .04), (side * .60, .35, -1.90), "rubber", part, rot=(0, -side * .55, 0), edge=0)
        box(f"cheek{side}", (.012, .088, .10), (side * .665, .35, -2.06), "trim", part, rot=(0, -side * .2, 0), edge=.003)
        for k in range(3):
            box(f"sgrille{side}{k}", (.21, .006, .03), (side * .645, .328 + k * .021, -2.035), "metal", part, rot=(.25, -side * .60, 0), edge=.0015, segments=1)
        lathe(f"fog{side}", [(.017, .01), (.017, -.006), (.010, -.010), (0, -.011)], (side * .575, .352, -2.125), "head", part, axis="z", segments=16, rot=(0, -side * .4, 0))
    if option == "ram":
        parts.ram_bar(part, fz)
        return
    reach, wide = (.125, 1.09) if option == "stock" else (.215, 1.13)
    spl = [(x * wide, .262, z - reach) for x, z in zip(FX, FZ)] + [(.885, .262, -1.80)]
    rows = [[(x, .266, z) for x, _, z in spl], [(x * .97, .270, z + .10) for x, _, z in spl], [(x * .88, .272, max(z + .34, -1.9)) for x, _, z in spl]]
    panels, _ = cage(rows, lambda i, j: "splitter", level=2)
    c.flip_to(panels["splitter"], (0, 1, 0))
    panel("splitter", panels["splitter"], "accent", part, gap=0, thick=.020, edge=.005)
    for side in (-1, 1):
        if option == "splitter":
            parts.track_splitter(side, part, fz)
        prism(f"canard{side}", [(0, 0), (side * .075, .008), (side * .070, .016), (0, .010)], .17, (side * .80, .345, -2.02), "trim", part, rot=(-.22, 0, 0), edge=.002)
        for x in (.22, .46):
            tube(f"splitstay{side}{x}", [(side * x, .268, fz(x) - reach + .04), (side * x * .97, .398, fz(x) - .040)], .0065, "steel", part, sides=8, smooth_curve=False)
        # Fence at the end of the splitter.
        box(f"endplate{side}", (.012, .105, .30), (side * .876, .305, -1.93), "accent", part, rot=(.0, -side * .10, 0), edge=.004, taper=(1, .72))


# ---------- sides, vents, underbody ----------

def build_details(solid):
    for side, tag in ((-1, "L"), (1, "R")):
        # Intake behind the door.
        box(f"intake{side}", (.05, .20, .44), (side * .835, .70, .58), "rubber", edge=0, rot=(0, side * -.14, 0))
        for k in range(5):
            box(f"intakeslat{side}{k}", (.05, .010, .38), (side * .885, .665 + k * .032, .57), "trim", rot=(0, side * -.13, side * .3), edge=.002, segments=1)
        # Louvres let into the haunch shoulder and the fender top.
        louvres(solid["quarter_" + tag], side, .765, .47, 5, .16, "q")
        louvres(solid["fender_" + tag], side, .735, -1.12, 6, .15, "f")
        # Side marker, tow eye cover and jacking point.
        box(f"sidemark{side}", (.010, .014, .11), (side * .958, .640, -1.62), "amber", rot=(0, side * .05, side * .1), edge=.003)
        # Black cap at the front fender top.
        cap(solid["fender_" + tag], side)
        # Door: handle, shut line, camera mirror.
        box(f"handle{side}", (.012, .020, .13), (side * .800, .735, .02), "trim", rot=(0, side * -.09, side * .25), edge=.005)
        tube(f"mirrorarm{side}", [(side * .52, .88, -.70), (side * .64, .955, -.72), (side * .74, .975, -.70)], .010, "trim", sides=8)
        box(f"mirror{side}", (.105, .055, .13), (side * .775, .978, -.70), "trim", rot=(0, side * -.12, 0), edge=.020, segments=3, taper=(.85, .7))
        box(f"mirrorglass{side}", (.075, .034, .006), (side * .775, .976, -.633), "accent", rot=(0, side * -.12, 0), edge=.002)
        parts.skirts(side)
        # Sill skirt.
        rows = []
        for z, x, y in ((-1.20, .90, .36), (-.95, .895, .325), (-.55, .875, .315), (-.1, .872, .315), (.35, .912, .315), (.72, .950, .325), (.95, .955, .37)):
            rows.append([(side * (x - .06), y + .05, z), (side * x, y + .045, z), (side * (x + .025), y + .010, z), (side * (x + .018), y - .020, z), (side * (x - .10), y - .022, z)])
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .7, 2: .8, 3: .8}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        for k in range(4):
            z = -.62 + k * .30
            box(f"sillclip{side}{k}", (.012, .030, .045), (side * (.895 + max(0, k - 1) * .018), .322, z), "metal", "sideSkirts_stock", edge=.003)

    # Hood: raised centre plate and two vents.
    hood = solid["hood"]
    for side in (-1, 1):
        louvres(hood, side, .385, -1.40, 7, .13, "h", "hood_stock", -.35)
        for z in (-1.98, -1.04):
            p, n = c.surface_hit(hood, side * .38, z)
            for option in ("stock", "vented", "scoop"):
                lathe(f"hoodpin{option}{side}{z}", [(.016, -.004), (.016, .004), (.008, .006), (.006, .014), (0, .015)], (side * .38, p.z, z), "steel", "hood_" + option, segments=14)

    p, _ = c.surface_hit(hood, 0, -1.22)
    rows = []
    for z, w, h in ((-1.50, .10, .004), (-1.44, .115, .022), (-1.25, .13, .034), (-1.06, .14, .034), (-1.00, .14, .026)):
        y = c.surface_hit(hood, 0, max(-1.7, min(-1.0, z)))[0].z
        rows.append([(0, y + h, z), (w * .8, y + h * .95, z), (w, y - .012, z)])
    panels, _ = cage(rows, lambda i, j: "scoop", crease_cols={1: .8}, crease_rows={1: .5, 3: .8}, level=2)
    c.flip_to(panels["scoop"], (0, 1, 0))
    panel("hoodscoop", panels["scoop"], "accent", "hood_stock", gap=0, thick=.01, edge=.002)

    parts.hood_pieces(hood, louvres)

    # Underbody: floor, ribs, tunnel.
    box("floor", (1.30, .10, 2.9), (0, .375, .0), "trim", edge=.02)
    box("floorR", (1.0, .22, .9), (0, .46, 1.6), "rubber", edge=.02)
    box("floorF", (1.0, .14, .9), (0, .42, -1.7), "rubber", edge=.02)
    for k in range(9):
        box(f"floorrib{k}", (1.24, .014, .03), (0, .322, -1.2 + k * .30), "metal", edge=.003, segments=1)
    for side in (-1, 1):
        box(f"well{side}", (.10, .16, .62), (side * .52, .50, 1.77), "rubber", edge=.01)
        box(f"wellF{side}", (.10, .14, .62), (side * .50, .47, -1.72), "rubber", edge=.01)
        tube(f"keel{side}", [(side * .34, .318, -1.4), (side * .36, .312, 0), (side * .34, .318, 1.5)], .014, "steel", sides=8)

    # Pod housings: a liner let into the body, a forged arm and a damper.
    for side in (-1, 1):
        lathe(f"liner{side}F", [(.232, -.045), (.240, -.035), (.240, .035), (.16, .06), (0, .06)], (side * (FRONT_POD_X - .02), .515, -1.75), "trim", segments=40)
        lathe(f"liner{side}R", [(.225, .03), (.232, .04), (.232, .09), (.14, .11), (0, .11)], (side * .72, .50, 1.77), "trim", segments=40)
        for tag, px, pz, root in (("F", FRONT_POD_X, -1.75, -1.10), ("R", .74, 1.77, 1.06)):
            back = 1 if root > pz else -1
            tube(f"arm{side}{tag}", [(side * .56, .385, root), (side * .62, .40, pz + back * .42), (side * px, .445, pz + back * .20), (side * px, .475, pz)], .030, "metal", sides=12)
            tube(f"arm2{side}{tag}", [(side * .44, .40, root + back * .02), (side * .50, .43, pz + back * .34), (side * (px - .05), .475, pz + back * .10)], .018, "steel", sides=8)
            tube(f"damper{side}{tag}", [(side * .60, .50, pz + back * .40), (side * .66, .43, pz + back * .30)], .024, "copper", sides=10, smooth_curve=False)
            lathe(f"pivot{side}{tag}", [(0, -.045), (.040, -.045), (.045, -.035), (.045, .035), (.040, .045), (0, .045)], (side * .56, .385, root), "steel", segments=18)

    # Rivets along the panel edges.
    spots = []
    def add(target, points):
        for x, z in points:
            hit = c.surface_hit(target, x, z)
            if hit and hit[1].z > .1:
                spots.append(hit)
    for side, tag in ((-1, "L"), (1, "R")):
        add(solid["haunch_" + tag], [(side * .572, z) for z in (.90, 1.05, 1.22, 1.40, 1.58, 1.76, 1.94, 2.08)])
        add(solid["haunch_" + tag], [(side * .885, z) for z in (.88, 1.12, 1.36, 1.60, 1.84, 2.02)])
        add(solid["haunch_" + tag], [(side * x, .835) for x in (.64, .74, .84)] + [(side * x, 2.09) for x in (.66, .76, .86)])
        add(solid["quarter_" + tag], [(side * x, .765) for x in (.63, .72, .81)] + [(side * .60, .45), (side * .61, .6)])
        add(solid["fender_" + tag], [(side * .60, z) for z in (-1.75, -1.45, -1.2, -.95, -.72)] + [(side * .82, z) for z in (-1.7, -1.4, -1.1, -.85)])
        add(solid["deck_" + tag], [(side * .325, z) for z in (.88, 1.18, 1.5, 1.98)] + [(side * .505, z) for z in (.88, 1.2, 1.55, 1.98)])
        add(solid["door_" + tag], [(side * .62, z) for z in (-.46, -.2, .1, .27)])
    c.rivets("rivets", spots)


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


def cap(target, side):
    bm = bmesh.new()
    nx, nz = 5, 6
    grid = []
    for i in range(nx + 1):
        line = []
        for j in range(nz + 1):
            x, z = side * (.665 + .15 * i / nx), -1.78 + .26 * j / nz
            hit = c.surface_hit(target, x, z)
            p = hit[0] + hit[1] * .010 if hit else G(x, .87, z)
            line.append(bm.verts.new(p))
        grid.append(line)
    for i in range(nx):
        for j in range(nz):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    c.flip_to(bm, (0, 1, 0))
    panel(f"fendercap{side}", bm, "trim", gap=0, thick=.012, edge=.004)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    build_deck(solid)
    build_tail()
    build_wing("spoiler_stock")
    parts.wing_gt("spoiler_gt", tail_z)
    parts.seal("spoiler_none", tail_z)
    build_tail_core()
    build_thrusters("thrusters_stock")
    parts.thrusters_vector("thrusters_vector", THRUSTER)
    parts.thrusters_quad("thrusters_quad", THRUSTER)
    build_diffuser("diffuser_stock")
    parts.diffuser_race("diffuser_race")
    parts.diffuser_guard("diffuser_guard")
    build_nose()
    for option in ("stock", "splitter", "ram"):
        build_front(option)
    x, y, z = POD
    for name, px, pz, rear in (("RL", -x, z, True), ("RR", x, z, True), ("FL", -FRONT_POD_X, -z + .02, False), ("FR", FRONT_POD_X, -z + .02, False)):
        build_pod("pod" + name, px, y, pz, rear, "pods_stock_" + name)
        parts.pod_ring("ring" + name, px, y, pz, "pods_ring_" + name)
        parts.pod_shrouded("shroud" + name, px, y, pz, "pods_shrouded_" + name)
    build_details(solid)
    c.link_all()
    tris = {}
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            tris[ob["part"]] = tris.get(ob["part"], 0) + sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print("TRIS", sum(tris.values()), tris, flush=True)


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
    print("decals done", flush=True)
    meshes = c.merge_parts()
    solid = [ob for ob in meshes if ob["part"] != "glass" and not ob["part"].startswith("decal")]
    c.vertex_masks(solid)
    for name, at in {**{f"thruster_{t}": (s * THRUSTER[0], THRUSTER[1], THRUSTER[2]) for t, s in (("L", -1), ("R", 1))}, **{f"pod_{t}": (x * POD[0], POD[1], z) for t, x, z in (("FL", -FRONT_POD_X / POD[0], -1.75), ("FR", FRONT_POD_X / POD[0], -1.75), ("RL", -1, 1.77), ("RR", 1, 1.77))}}.items():
        empty = bpy.data.objects.new(name, None)
        empty.location = G(*at)
        bpy.context.scene.collection.objects.link(empty)
    c.export_glb(meshes, os.path.join(out, "hero.glb"))


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    build()
    if "--views" in args:
        out = os.environ.get("NSR_RENDERS", os.path.join(os.environ["TEMP"], "opencode", "hero"))
        os.makedirs(out, exist_ok=True)
        c.studio()
        chosen = args[args.index("--parts") + 1] if "--parts" in args else ""
        c.show_only(dict(pair.split("=") for pair in chosen.split(",") if pair))
        c.shoot(out, args[args.index("--views") + 1].split(","))
    if "--export" in args:
        export()
