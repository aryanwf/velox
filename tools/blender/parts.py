"""Optional parts for the hero car: two more options for each slot in PART_CATALOG (src/core/vehicleConfig.ts).

Everything a part bolts to stays on the body, so no option can leave a gap. The stock parts are in hero.py.
"""
import math

import bmesh

import carlib as c
from carlib import G, box, cage, lathe, panel, prism, strip, tube

TAU = math.tau


# ---------- hoods: details on a copy of the hood panel ----------

def hood_pieces(hood, louvres):
    """Vented: a carbon centre strip between long louvre banks. Scoop: a tall intake with a grille and straps."""
    for side in (-1, 1):
        louvres(hood, side, .30, -1.38, 13, .27, "hv", "hood_vented", -.25)
        louvres(hood, side, .385, -1.62, 5, .13, "hs", "hood_scoop", -.35)
    shapes = {
        "vented": ((-1.90, .05, .003), (-1.86, .07, .010), (-1.45, .09, .014), (-1.06, .11, .016), (-1.01, .11, .010)),
        "scoop": ((-1.66, .16, .115), (-1.60, .18, .128), (-1.40, .19, .118), (-1.14, .17, .075), (-1.00, .13, .020)),
    }
    for option, stations in shapes.items():
        rows = []
        for z, w, h in stations:
            y = c.surface_hit(hood, 0, max(-1.95, min(-1.0, z)))[0].z
            rows.append([(0, y + h, z), (w * .82, y + h * .94, z), (w, y + h * .45, z), (w * 1.12, y - .014, z)])
        panels, _ = cage(rows, lambda i, j: "piece", crease_cols={1: .8, 3: 1}, crease_rows={0: 1, 1: .6}, level=2)
        c.flip_to(panels["piece"], (0, 1, 0))
        panel("hoodpiece" + option, panels["piece"], "accent", "hood_" + option, gap=0, thick=.014, edge=.004)
    y = c.surface_hit(hood, 0, -1.62)[0].z
    box("scoopback", (.30, .11, .01), (0, y + .045, -1.56), "rubber", "hood_scoop", edge=0)
    for k in range(5):
        box(f"scoopbar{k}", (.29, .006, .02), (0, y + .012 + k * .021, -1.635), "metal", "hood_scoop", edge=.0015, segments=1)
    for side in (-1, 1):
        box(f"scoopstrap{side}", (.10, .008, .03), (side * .23, y + .022, -1.34), "steel", "hood_scoop", rot=(.15, 0, side * -.12), edge=.002)


# ---------- side skirts ----------

SILL = ((-1.20, .90, .36), (-.95, .895, .325), (-.55, .875, .315), (-.1, .872, .315), (.35, .912, .315), (.72, .950, .325), (.95, .955, .37))


def sill_x(z):
    for a, b in zip(SILL, SILL[1:]):
        if z <= b[0]:
            return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0])
    return SILL[-1][1]


def skirts(side):
    # Blade: a thin carbon shelf with winglets.
    part = "sideSkirts_blade"
    rows = [[(side * (x - .06), y + .05, z), (side * x, y + .045, z), (side * (x + .012), y - .02, z), (side * (x + .060), y - .060, z),
             (side * (x + .060), y - .075, z), (side * (x - .06), y - .064, z)] for z, x, y in SILL]
    panels, _ = cage(rows, lambda i, j: "skirt", crease_cols={1: .8, 2: .85, 3: .9, 4: .9}, level=2, mirror=False)
    c.flip_to(panels["skirt"], (side, .2, 0))
    panel(f"blade{side}", panels["skirt"], "accent", part, gap=0, thick=.012)
    for k in range(6):
        z = -1.0 + k * .36
        box(f"stay{side}{k}", (.05, .008, .02), (side * (sill_x(z) + .030), .300, z), "steel", part, rot=(0, 0, side * .5), edge=.002, segments=1)
    for z, h, x in ((-1.10, .10, .955), (.88, .16, 1.0)):
        box(f"winglet{side}{z}", (.008, h, .16), (side * x, .29 + h * .4, z), "accent", part, edge=.003, taper=(1, .55))
    # Armoured: bolted plates on a deep box sill.
    part = "sideSkirts_armored"
    rows = [[(side * (x - .06), y + .11, z), (side * (x + .015), y + .11, z), (side * (x + .040), y + .066, z), (side * (x + .040), y - .028, z),
             (side * (x + .005), y - .055, z), (side * (x - .10), y - .055, z)] for z, x, y in SILL]
    panels, _ = cage(rows, lambda i, j: "skirt", crease_cols={1: .8, 2: .85, 3: .9, 4: .9}, level=2, mirror=False)
    c.flip_to(panels["skirt"], (side, .2, 0))
    panel(f"armour{side}", panels["skirt"], "metal", part, gap=0, thick=.012)
    for k in range(6):
        z = -.95 + k * .36
        x = sill_x(z)
        box(f"plate{side}{k}", (.018, .125, .31), (side * (x + .046), .335, z), "secondary" if k % 3 == 1 else "trim", part, edge=.005)
        for dy in (-.045, .045):
            for dz in (-.12, .12):
                box(f"platebolt{side}{k}{dy}{dz}", (.010, .016, .016), (side * (x + .058), .335 + dy, z + dz), "steel", part, edge=.003, segments=1)


# ---------- front bumpers ----------

def track_splitter(side, part, fz):
    """Second dive plane, a tall end fence and turning vanes, on the longer splitter."""
    prism(f"canard2{side}", [(0, 0), (side * .11, .012), (side * .10, .024), (0, .016)], .24, (side * .815, .395, -1.98), "accent", part, rot=(-.30, 0, 0), edge=.003)
    box(f"fence{side}", (.012, .17, .36), (side * .905, .335, -1.95), "accent", part, rot=(0, -side * .10, 0), edge=.004, taper=(1, .6))
    for k in range(3):
        x = .36 + k * .11
        box(f"vane{side}{k}", (.006, .07, .16), (side * x, .30, fz(x) - .10), "accent", part, rot=(0, side * -.3, 0), edge=.002, taper=(1, .5))


def ram_bar(part, fz):
    """Welded tube guard with a skid plate, tow eyes and two work lights."""
    for name, y, xs in (("top", .455, (.62, .50, .30, 0)), ("low", .315, (.74, .55, .30, 0))):
        line = [(x, y, fz(x) - .118) for x in xs]
        tube("ram" + name, [(-x, y_, z) for x, y_, z in line] + line[::-1][1:], .026, "metal", part, sides=14, resolution=8)
    for side in (-1, 1):
        tube(f"ramside{side}", [(side * .62, .455, fz(.62) - .118), (side * .74, .44, fz(.74) - .07), (side * .79, .38, fz(.78) - .03), (side * .74, .315, fz(.74) - .118)], .024, "metal", part, sides=12)
        for x in (.20, .44):
            z = fz(x) - .118
            tube(f"ramup{side}{x}", [(side * x, .455, z), (side * x, .315, z)], .018, "metal", part, sides=10, smooth_curve=False)
            tube(f"rammount{side}{x}", [(side * x, .385, z), (side * x, .385, fz(x) + .05)], .020, "steel", part, sides=10, smooth_curve=False)
        at = (side * .32, .515, fz(.32) - .115)
        lathe(f"work{side}", [(0, .045), (.040, .045), (.047, .030), (.047, -.012), (.041, -.016), (.039, -.006), (0, -.006)], at, "trim", part, axis="z", segments=24)
        lathe(f"worklens{side}", [(.037, -.007), (.030, -.013), (0, -.015)], at, "head", part, axis="z", segments=20)
        tube(f"tow{side}", [(side * .52, .315, fz(.52) - .13), (side * .52, .265, fz(.52) - .19), (side * .60, .265, fz(.60) - .17), (side * .60, .315, fz(.60) - .11)], .013, "rust", part, sides=10)
    rows = [[(x, .300, fz(x) - .10) for x in (0, .25, .5, .72)], [(x, .262, fz(x) + .02) for x in (0, .25, .5, .76)], [(x, .255, fz(x) + .30) for x in (0, .25, .5, .72)]]
    panels, _ = cage(rows, lambda i, j: "skid", crease_rows={1: .8}, level=2)
    c.flip_to(panels["skid"], (0, -1, 0))
    panel("skid", panels["skid"], "steel", part, gap=0, thick=.012, edge=.003)


# ---------- spoilers ----------

def wing_gt(part, tail_z):
    """A tall wing on swan necks."""
    span, y0, zc = .92, 1.235, 2.12
    section = ((-.012, -.145), (.006, -.150), (.020, -.090), (.026, 0), (.040, .115), (.046, .150), (.036, .150), (.012, .02), (-.006, -.08), (-.012, -.145))
    rows = [[(span * k / 7, y0 - .018 * (k / 7) ** 2 + dy, zc + dz) for dy, dz in section] for k in range(8)]
    panels, _ = cage(rows, lambda i, j: "wing", crease_cols={0: 1, 5: .95, 6: .95, 9: 1}, level=2)
    bm = panels["wing"]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("wing", bm, "accent", part)
    for side in (-1, 1):
        prism(f"end{side}", [(-.006, -.12), (.006, -.12), (.006, .085), (-.006, .085)], .36, (side * (span + .005), y0, zc - .18), "primary", part, edge=.003)
        box(f"endstrip{side}", (.016, .012, .36), (side * (span + .005), y0 + .088, zc), "accent", part, edge=.003)
        for dx in (-.010, .010):
            x = side * (.41 + dx)
            tube(f"neck{side}{dx}", [(x, .86, 1.93), (x, 1.06, 1.86), (x, 1.30, 1.88), (x, 1.262, 2.07)], .009, "metal", part, sides=8)
        box(f"neckplate{side}", (.010, .30, .07), (side * .41, 1.06, 1.895), "metal", part, rot=(-.08, 0, 0), edge=.003, taper=(1, .8))
        box(f"foot{side}", (.085, .014, .16), (side * .41, .884, 1.93), "steel", part, rot=(.04, 0, 0), edge=.004)
    seal(part, tail_z)


def seal(part, tail_z):
    """Closes the seam the stock wing sits in. On its own it is the 'no spoiler' option."""
    points = [(x, .8635 if abs(x) < .53 else .8705, tail_z(x) - .078) for x in (-.56, -.4, -.2, 0, .2, .4, .56)]
    strip("seal", points, (0, 0, 1), .05, "rubber", part, depth=.010, depth_dir=(0, 1, 0))


# ---------- diffusers ----------

def diffuser_race(part):
    """A full ramp with tall strakes and a rain light."""
    rows = [[(x, y, z) for x in (0, .2, .4, .60)] for y, z in ((.285, 1.55), (.275, 1.80), (.300, 2.08), (.345, 2.33), (.352, 2.36))]
    panels, _ = cage(rows, lambda i, j: "ramp", crease_rows={3: .8}, level=2)
    c.flip_to(panels["ramp"], (0, -1, 0))
    panel("ramp", panels["ramp"], "accent", part, gap=0, thick=.014, edge=.004)
    outline = [(1.72, .285), (2.10, .295), (2.36, .345), (2.38, .30), (2.34, .215), (2.10, .185), (1.80, .235)]
    for x in (-.60, -.42, -.14, .14, .42, .60):
        lean = (1 if x > 0 else -1) * .10
        bm = bmesh.new()
        a, b = ([bm.verts.new(G(x + dx + lean * max(0, z - 2.0), y, z)) for z, y in outline] for dx in (-.005, .005))
        bm.faces.new(a)
        bm.faces.new(b[::-1])
        for k in range(len(outline)):
            n = (k + 1) % len(outline)
            bm.faces.new((a[k], a[n], b[n], b[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.bevel(c.new_object(f"strake{x}", bm, "accent" if abs(x) < .5 else "primary", part, 30), .003)
    box("rainlight", (.13, .030, .02), (0, .322, 2.375), "rubber", part, edge=.004)
    for k in range(5):
        box(f"rainled{k}", (.016, .016, .01), (-.046 + k * .023, .322, 2.387), "tail", part, edge=.002, segments=1)


def diffuser_guard(part):
    """Steel skid plate and a tube bumper around the nozzles."""
    rows = [[(x, y, z) for x in (0, .25, .50, .62)] for y, z in ((.280, 1.60), (.262, 1.95), (.268, 2.22), (.300, 2.34))]
    panels, _ = cage(rows, lambda i, j: "skid", crease_rows={2: .7}, level=2)
    c.flip_to(panels["skid"], (0, -1, 0))
    panel("skid", panels["skid"], "steel", part, gap=0, thick=.014, edge=.004)
    half = [(.56, .52, 2.20), (.58, .44, 2.36), (.54, .28, 2.42), (.25, .262, 2.44), (0, .262, 2.44)]
    tube("hoop", [(-x, y, z) for x, y, z in half] + half[::-1][1:], .024, "metal", part, sides=14, resolution=8)
    for x in (-.31, 0, .31):
        tube(f"hoopstay{x}", [(x, .272, 2.20), (x, .262, 2.44)], .017, "metal", part, sides=10, smooth_curve=False)
    ring = [(.030 + .009 * math.cos(q * TAU / 8), .009 * math.sin(q * TAU / 8)) for q in range(9)]
    for side in (-1, 1):
        lathe(f"shackle{side}", ring, (side * .16, .235, 2.455), "rust", part, axis="z", segments=20)


# ---------- thrusters ----------

def nozzle(name, x, y, z, r, part, blades=13):
    """A plain jet of any radius: shroud, fan and a glowing lower arc."""
    o, q = (x, y, z), r / .156
    lathe(name + "shroud", [(a * q, b * q) for a, b in ((.118, -.60), (.140, -.36), (.153, -.06), (.156, 0), (.150, .012), (.139, .014), (.132, .006), (.120, -.12), (.112, -.23), (0, -.235))], o, "metal", part, axis="z", segments=40)
    lathe(name + "hub", [(0, -.055 * q), (.030 * q, -.10 * q), (.040 * q, -.23 * q)], o, "steel", part, axis="z", segments=18)
    for k in range(blades):
        a = k * TAU / blades
        box(f"{name}blade{k}", (.030 * q, .080 * q, .004), (x + .076 * q * math.sin(a), y - .076 * q * math.cos(a), z - .165 * q), "steel", part, rot=(0, .7, a), edge=0)
    arc = [((.1265 + .0075 * math.cos(t * TAU / 8)) * q, (-.012 + .0075 * math.sin(t * TAU / 8)) * q) for t in range(9)]
    lathe(name + "arc", arc, o, "glow", part, axis="z", segments=30, start=-1.25, sweep=2.5)


def thrusters_vector(part, at):
    """Two rows of petals that close around each jet, with their rams."""
    for side in (-1, 1):
        x, y, z = side * at[0], at[1], at[2] - .06
        nozzle(f"vec{side}", x, y, z - .02, .138, part)
        n = 14
        for k in range(n):
            a = k * TAU / n
            for r, dz, size, lean, zone in ((.160, -.03, (.068, .008, .16), .04, "metal"), (.152, .09, (.062, .006, .12), .16, "steel" if k % 2 else "metal")):
                # Built pointing down, then leaned in and turned about the jet axis.
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1)
                for v in bm.verts:
                    px, py, pz = v.co.x * size[0], v.co.z * size[1], v.co.y * size[2]
                    if pz > 0:
                        px *= .84
                    rad = r - py - lean * (pz + size[2] / 2)
                    v.co = G(x + px * math.cos(a) + rad * math.sin(a), y + px * math.sin(a) - rad * math.cos(a), z + dz + pz)
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
                c.bevel(c.new_object(f"petal{side}{k}{dz}", bm, zone, part, 30), .002, 1)
            if k % 3 == 0:
                tube(f"ram{side}{k}", [(x + .176 * math.sin(a), y - .176 * math.cos(a), z - .17), (x + .168 * math.sin(a), y - .168 * math.cos(a), z + .04)], .007, "copper", part, sides=8, smooth_curve=False)
        lathe(f"vring{side}", [(.158, -.125), (.174, -.12), (.174, -.095), (.160, -.09)], (x, y, z), "trim", part, axis="z", segments=48)


def thrusters_quad(part, at):
    for side in (-1, 1):
        for x in (.205, .415):
            nozzle(f"quad{side}{x}", side * x, at[1], at[2] - .01, .098, part, 11)
        box(f"quadplate{side}", (.44, .225, .02), (side * .31, at[1], 2.17), "metal", part, edge=.008)
        for dx in (-.20, .20):
            for dy in (-.095, .095):
                box(f"quadbolt{side}{dx}{dy}", (.016, .016, .012), (side * .31 + dx, at[1] + dy, 2.184), "steel", part, edge=.003, segments=1)
        tube(f"quadfeed{side}", [(side * .31, .54, 2.10), (side * .31, .52, 2.22), (side * .31, .44, 2.235), (side * .31, .34, 2.20)], .012, "copper", part, sides=8)


# ---------- hover pods ----------

def pod_mount(name, x, y, z, part):
    side = 1 if x > 0 else -1
    tube(name + "strut", [(x - side * .02, y + .07, z), (x - side * .08, y + .15, z - .02), (x - side * .20, y + .20, z - .04)], .030, "metal", part, sides=10)


def pod_ring(name, x, y, z, part):
    """An open ring, lit inside and out, on three spokes."""
    o = (x, y, z)
    lathe(name + "ring", [(.176, .030), (.200, .052), (.236, .050), (.250, .030), (.250, -.040), (.236, -.062), (.200, -.064), (.176, -.040), (.176, .030)], o, "accent", part, segments=52)
    lathe(name + "band", [(.250, .018), (.254, .014), (.254, .004), (.250, 0)], o, "steel", part, segments=52)
    lathe(name + "inner", [(.1755, .012), (.1735, .012), (.1735, -.022), (.1755, -.022)], o, "glow", part, segments=40)
    for k in range(24):
        lathe(f"{name}dash{k}", [(.2495, -.010), (.2525, -.010), (.2525, -.030), (.2495, -.030)], o, "glow", part, segments=3, start=k * TAU / 24, sweep=TAU / 24 * .72, smooth=20)
    lathe(name + "hub", [(0, .085), (.050, .085), (.060, .070), (.060, -.020), (.048, -.036), (0, -.040)], o, "metal", part, segments=28)
    for k in range(3):
        a = k * TAU / 3 + .5
        box(f"{name}spoke{k}", (.034, .030, .145), (x + .118 * math.sin(a), y + .005, z + .118 * math.cos(a)), "metal", part, rot=(0, a, 0), edge=.006)
    pod_mount(name, x, y, z, part)


def pod_shrouded(name, x, y, z, part):
    """A smooth painted disc with a dark skirt and one unbroken line of light."""
    o = (x, y, z)
    lathe(name + "lid", [(0, .098), (.060, .098), (.150, .090), (.215, .066), (.243, .030), (.246, .004)], o, "primary", part, segments=52, smooth=60)
    lathe(name + "skirt", [(.246, .002), (.251, -.004), (.251, -.052), (.236, -.072), (0, -.076)], o, "accent", part, segments=52)
    lathe(name + "line", [(.2505, -.018), (.2535, -.020), (.2535, -.030), (.2505, -.032)], o, "glow", part, segments=52)
    lathe(name + "groove", [(.162, .0885), (.166, .0925), (.172, .0915), (.176, .084)], o, "trim", part, segments=44)
    for k in range(12):
        lathe(f"{name}under{k}", [(.156, -.0775), (.198, -.0775)], o, "glow", part, segments=4, start=(k + .1) * TAU / 12, sweep=TAU / 12 * .8, smooth=0)
    pod_mount(name, x, y, z, part)
