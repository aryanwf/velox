"""Parts every road car needs: wheels, arches, brakes, exhausts and a cockpit. Game space, metres."""
import math

import bmesh
from mathutils import Vector

import carlib as c
from carlib import G, box, cage, lathe, panel, prism, strip, tube

TAU = math.tau


def lathe_x(name, profile, at, zone, part="body", segments=64, start=0.0, sweep=TAU, smooth=35):
    """Revolves (radius, x) points about the axle. Angle 0 points down, a quarter turn points back."""
    bm = bmesh.new()
    closed = abs(sweep - TAU) < 1e-6
    count = segments if closed else segments + 1
    rings = []
    for r, x in profile:
        rings.append([bm.verts.new(G(at[0] + x, at[1] - r * math.cos(start + sweep * k / segments), at[2] + r * math.sin(start + sweep * k / segments))) for k in range(count)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            n = (k + 1) % count
            bm.faces.new((a[k], b[k], b[n], a[n]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return bm if name is None else c.new_object(name, bm, zone, part, smooth)


# ---------- wheel arches ----------

def cut_arches(bm, arches, flare=0.012, reach=0.13, inner=.58):
    """Cuts true circles into the sides of a dense surface and swells the metal around them.

    arches: (y, z, radius). The grid is refined around each circle, faces inside it go, and the new border is
    moved onto it, so the edge is round however the grid runs. Only what lies outside `inner` is cut: on a low nose the
    slope between hood and wing is inside the circle too.
    """
    for y0, z0, radius in arches:
        def dist(co):
            return math.hypot(co.z - y0, -co.y - z0)

        def near(f):
            m = f.calc_center_median()
            return abs(m.x) > inner and abs(dist(m) - radius) < .055
        for _ in range(2):
            edges = {e for f in bm.faces if near(f) for e in f.edges if e.calc_length() > .012}
            if edges:
                bmesh.ops.subdivide_edges(bm, edges=list(edges), cuts=1, use_grid_fill=True, smooth=0)
        for v in bm.verts:
            r = dist(v.co)
            if abs(v.co.x) > inner + .02 and radius * .9 < r < radius + reach:
                t = 1 - max(0, r - radius) / reach
                v.co.x += math.copysign(flare * t * t * (3 - 2 * t), v.co.x)
        old = {v for v in bm.verts if v.is_boundary}
        gone = []
        for f in bm.faces:
            m = f.calc_center_median()
            if abs(m.x) > inner and dist(m) < radius:
                gone.append(f)
        bmesh.ops.delete(bm, geom=gone, context="FACES")
        for v in bm.verts:
            r = dist(v.co)
            if v.is_boundary and v not in old and abs(r - radius) < .03 and r > 1e-4:
                y, z = v.co.z - y0, -v.co.y - z0
                v.co.z, v.co.y = y0 + y * radius / r, -(z0 + z * radius / r)
        # Even out the spacing along the rim so that no slivers are left for the bevel.
        bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.is_boundary and abs(dist(v.co) - radius) < .001], dist=.0045)
    return bm


def arch_liner(name, side, y, z, radius, x_in, x_out):
    """The dark tub behind the wheel, open at the bottom and outside."""
    lathe_x(name, [(.10, side * x_in), (radius, side * x_in), (radius, side * x_out)], (0, y, z), "rubber", segments=30, start=1.05, sweep=TAU - 2.1)


# ---------- wheels: built once at the origin for the right-hand side, axle along x, outside at +x ----------

def tyre(part, radius, width, rim, style):
    h = width / 2
    wall = radius - rim
    outer = [
        (rim - .004, h * .80), (rim + .006, h * .86), (rim + wall * .16, h * .93), (rim + wall * .20, h * .945), (rim + wall * .23, h * .935),
        (rim + wall * .45, h * .99), (rim + wall * .60, h), (rim + wall * .66, h * .996), (rim + wall * .69, h * .985), (rim + wall * .84, h * .955), (radius - .010, h * .90), (radius - .003, h * .80),
    ]
    grooves = {"stock": (.44, .10), "slick": (.30,), "rally": (.52, .20)}[style]
    cut = {"stock": .0075, "slick": .005, "rally": .010}[style]
    half_groove = {"stock": .005, "slick": .003, "rally": .007}[style]
    tread = []
    for g in grooves:
        tread += [(radius, h * g + half_groove), (radius - cut, h * g + half_groove - .001), (radius - cut, h * g - half_groove + .001), (radius, h * g - half_groove)]
    right = outer + tread
    profile = right + [(r, -x) for r, x in reversed(right)]
    # Every few segments is a sideways groove through the shoulder blocks.
    pitch = {"stock": 4, "slick": 8, "rally": 4}[style]
    segments = {"stock": 96, "slick": 96, "rally": 96}[style]
    bm = bmesh.new()
    rings = []
    for r, x in profile:
        block = r > radius - .004 and abs(x) > h * (grooves[0] + .02)
        ring = []
        for k in range(segments):
            dip = cut * .8 if block and k % pitch == 0 else 0
            a = TAU * (k + (abs(x) / h) * .9 * (1 if x > 0 else -1)) / segments if r > radius - .012 else TAU * k / segments
            ring.append(bm.verts.new(G(x, -(r - dip) * math.cos(a), (r - dip) * math.sin(a))))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            n = (k + 1) % segments
            bm.faces.new((a[k], b[k], b[n], a[n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("tyre", bm, "rubber", part, 28)
    if style == "rally":
        for k in range(72):
            a = TAU * k / 72
            x = h * (-.78, -.30, .36, .70)[k % 4]
            box(f"stud{k}", (.007, .006, .007), (x, -(radius + .001) * math.cos(a), (radius + .001) * math.sin(a)), "steel", part, rot=(-a, 0, 0), edge=0)
    # Moulded lettering band and rim protector.
    for start in (0.2, 0.2 + TAU / 2):
        for k in range(9):
            a = start + k * .115
            r = rim + wall * .54
            box(f"mould{start}{k}", (.0016, .020, .020 if k % 3 else .012), (h * .998, -r * math.cos(a), r * math.sin(a)), "rubber", part, rot=(-a, 0, 0), edge=0)


def rim_blank(part, rim, width, lip=.012):
    """Barrel and lip, shared by all designs."""
    h = width / 2
    lathe_x("barrel", [(rim - .004, h * .80), (rim + lip * .5, h * .845), (rim + lip * .5, h * .80), (rim - .010, h * .77), (rim - .020, h * .62), (rim - .030, h * .30), (rim - .034, -h * .30), (rim - .014, -h * .75), (rim + .004, -h * .82)],
            (0, 0, 0), "rim", part, segments=72)


def spokes(part, rim, width, count, hub_x, twin=0.0, w0=.030, w1=.020, thick=.024, dish=.0, zone="rim"):
    """Tapered, bevelled spokes swept from hub to barrel; twin > 0 splits each into a pair."""
    h = width / 2
    r0, r1 = .052, rim - .014
    outer_x = h * .74
    for k in range(count):
        a = TAU * k / count
        for s in ((-1, 1) if twin else (0,)):
            rows = []
            for t in (0, .12, .35, .65, .9, 1):
                r = r0 + (r1 - r0) * t
                w = (w0 + (w1 - w0) * t) * (1.25 if t in (0, 1) else 1)
                # Concave: out at the rim, in at the hub.
                x = hub_x + (outer_x - hub_x) * (t ** (1.5 + dish))
                off = s * twin * t
                section = []
                for u, d in ((-1, -thick), (-1, -.006), (-.62, 0), (.62, 0), (1, -.006), (1, -thick)):
                    across = off + u * w / 2
                    section.append((x + d, -(r * math.cos(a) - across * math.sin(a)), r * math.sin(a) + across * math.cos(a)))
                rows.append(section)
            bm = bmesh.new()
            grid = [[bm.verts.new(G(*p)) for p in row] for row in rows]
            for p, q in zip(grid, grid[1:]):
                for i in range(5):
                    bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
                bm.faces.new((p[5], p[0], q[0], q[5]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            ob = c.new_object(f"spoke{k}{s}", bm, zone, part, 32)
            ob["weighted"] = True


def hub(part, hub_x, lugs=5, zone="rim"):
    lathe_x("hub", [(.070, hub_x - .045), (.070, hub_x - .006), (.064, hub_x), (.036, hub_x + .001), (.034, hub_x + .008), (.030, hub_x + .012), (0, hub_x + .012)], (0, 0, 0), zone, part, segments=40)
    lathe_x("cap", [(.024, hub_x + .012), (.023, hub_x + .0145), (0, hub_x + .015)], (0, 0, 0), "accent", part, segments=24)
    for k in range(lugs):
        a = TAU * (k + .5) / lugs
        lathe_x(f"lug{k}", [(.0085, -.004), (.0085, .010), (.006, .013), (0, .013)], (hub_x, -.050 * math.cos(a), .050 * math.sin(a)), "steel", part, segments=6, smooth=20)


def rims(option, end, radius, width, rim, stock="paired"):
    """The three rim options for one axle ('F' or 'R'). `stock` is the design the car leaves the factory with."""
    part = f"rims_{option}_{end}"
    h = width / 2
    if option == "stock" and stock == "classic":  # five broad cast spokes behind a bright, stepped lip
        rim_blank(part, rim, width, lip=.016)
        lathe_x("dish", [(rim - .004, h * .80), (rim - .010, h * .77), (rim - .016, h * .56), (rim - .030, h * .53), (rim - .033, h * .40)], (0, 0, 0), "steel", part, segments=72)
        spokes(part, rim - .018, width * .62, 5, h * .40, w0=.070, w1=.052, thick=.032)
        hub(part, h * .40, zone="steel")
    elif option == "stock" and stock == "fine":  # ten slim blades out to the edge, for a large rim
        rim_blank(part, rim, width, lip=.008)
        spokes(part, rim, width, 10, h * .46, w0=.030, w1=.020, thick=.026, dish=.4)
        hub(part, h * .46)
    elif option == "stock" and stock == "star":  # seven blades that fork towards the edge
        rim_blank(part, rim, width, lip=.007)
        spokes(part, rim, width, 7, h * .50, twin=.044, w0=.026, w1=.015, thick=.030, dish=.2)
        hub(part, h * .50, lugs=1)
    elif option == "stock":  # ten thin spokes in five pairs
        rim_blank(part, rim, width)
        spokes(part, rim, width, 5, h * .42, twin=.040, w0=.030, w1=.022)
        hub(part, h * .42)
    elif option == "mesh":  # crossed lattice
        rim_blank(part, rim, width)
        spokes(part, rim, width, 10, h * .50, twin=.030, w0=.020, w1=.012, thick=.018)
        for k in range(10):
            a = TAU * (k + .5) / 10
            r = rim * .80
            box(f"web{k}", (.012, .010, .075), (h * .66, -r * math.cos(a), r * math.sin(a)), "rim", part, rot=(-a, 0, 0), edge=.003, segments=1)
        hub(part, h * .50)
    else:  # deep dish: a stepped lip and five flat blades set far in
        rim_blank(part, rim, width, lip=.018)
        lathe_x("dish", [(rim - .010, h * .76), (rim - .014, h * .30), (rim - .034, h * .26), (rim - .036, h * .18)], (0, 0, 0), "steel", part, segments=72)
        spokes(part, rim - .024, width * .32, 5, h * .20, w0=.062, w1=.070, thick=.020)
        hub(part, h * .20)
        for k in range(20):
            a = TAU * k / 20
            lathe_x(f"rivet{k}", [(.0045, 0), (.004, .004), (0, .0045)], (h * .262, -(rim - .025) * math.cos(a), (rim - .025) * math.sin(a)), "steel", part, segments=6)


def brakes(end, rim, width, disc):
    """The disc turns with the wheel; the caliper stays on the upright."""
    part = f"disc_{end}"
    x = -width * .10
    lathe_x("face", [(disc * .56, x + .014), (disc, x + .014), (disc, x + .004), (disc * .985, x + .002), (disc * .985, x - .006), (disc, x - .008), (disc, x - .018), (disc * .56, x - .018)], (0, 0, 0), "disc", part, segments=64)
    lathe_x("hat", [(disc * .58, x + .012), (disc * .50, x + .018), (disc * .48, x + .040), (.03, x + .044)], (0, 0, 0), "metal", part, segments=40)
    for k in range(48):
        a = TAU * k / 48 + (k % 3) * .02
        r = disc * (.66 + .12 * (k % 3))
        lathe_x(f"hole{k}", [(.0042, .0146), (0, .0147)], (x, -r * math.cos(a), r * math.sin(a)), "rubber", part, segments=6)
    part = f"caliper_{end}"
    # Above and ahead of the axle at the front, behind it at the rear.
    middle = 2.0 if end == "R" else TAU - 2.0
    spread = .62 if end == "F" else .50
    r0, r1 = disc * .62, disc + .024
    profile = [(r0, x + .034), (r0 + .012, x + .046), (r1 - .012, x + .046), (r1, x + .036), (r1, x - .040), (r1 - .012, x - .050), (r0 + .012, x - .050), (r0, x - .038), (r0, x + .034)]
    bm = lathe_x(None, profile, (0, 0, 0), None, segments=10, start=middle - spread, sweep=2 * spread)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("caliper", bm, "caliper", part, 30)
    for k in range(4 if end == "F" else 2):
        a = middle + (k - (1.5 if end == "F" else .5)) * spread * .48
        r = disc * .84
        lathe_x(f"piston{k}", [(.016, .044), (.016, .049), (.012, .051), (0, .051)], (x, -r * math.cos(a), r * math.sin(a)), "caliper", part, segments=16)
    # Upright, arm and damper reach inwards.
    lathe_x("upright", [(0, x - .02), (.060, x - .02), (.060, x - .085), (.035, x - .10), (0, x - .10)], (0, 0, 0), "metal", part, segments=20)
    tube("arm", [(x - .06, -.07, 0), (x - .22, -.10, .02), (x - .38, -.09, .10)], .016, "metal", part, sides=8)
    tube("arm2", [(x - .06, .09, 0), (x - .20, .10, -.02), (x - .34, .11, -.06)], .013, "metal", part, sides=8)
    tube("damper", [(x - .10, -.03, .04), (x - .24, .28, .05)], .022, "caliper", part, sides=10, smooth_curve=False)


def wheel_set(spec_front, spec_rear, stock="paired"):
    """spec: (tyre radius, tyre width, rim radius, disc radius)."""
    for end, (radius, width, rim, disc) in (("F", spec_front), ("R", spec_rear)):
        for option in ("stock", "mesh", "dish"):
            rims(option, end, radius, width, rim, stock)
        for option in ("stock", "slick", "rally"):
            tyre(f"tyres_{option}_{end}", radius, width, rim, option)
        brakes(end, rim, width, disc)


# ---------- exhaust ----------

def tailpipe(name, x, y, z, r, part, zone="steel"):
    lathe(name, [(r * .80, -.26), (r, -.20), (r, -.004), (r - .003, .004), (r - .009, .004), (r - .012, -.004), (r - .013, -.16), (0, -.17)], (x, y, z), zone, part, axis="z", segments=36)
    lathe(name + "soot", [(r - .0135, -.012), (r - .0145, -.155), (0, -.165)], (x, y, z), "rubber", part, axis="z", segments=30)
    for k in range(3):
        a = k * TAU / 3
        box(f"{name}vane{k}", (.004, r * .9, .10), (x + r * .42 * math.sin(a), y - r * .42 * math.cos(a), z - .10), "metal", part, rot=(0, 0, a), edge=0)


# ---------- cockpit ----------

def bucket_seat(name, x, y, z):
    """A shell with bolsters, cushion, headrest and belts."""
    rows = []
    # From the front of the cushion, back along it and up the backrest.
    for (sy, sz, w, wing) in ((.10, -.30, .23, .03), (.13, -.24, .24, .07), (.08, -.02, .23, .10), (.12, .13, .22, .12), (.30, .20, .23, .13), (.48, .26, .24, .10), (.60, .30, .20, .05), (.72, .335, .13, .03), (.80, .35, .12, .02)):
        rows.append([(x + side * u, y + sy + lift, z + sz - push) for side, u, lift, push in (
            (-1, w, wing * .55, wing), (-1, w * .82, wing * .3, wing * .7), (-1, w * .55, 0, 0), (1, 0, 0, -.01), (1, w * .55, 0, 0), (1, w * .82, wing * .3, wing * .7), (1, w, wing * .55, wing))])
    panels, _ = cage(rows, lambda i, j: "seat" if 1 < j < 4 else "side", crease_cols={2: .4, 4: .4}, level=2, mirror=False)
    for key, bm in panels.items():
        c.flip_to(bm, (0, .6, -1))
        panel(f"{name}{key}", bm, "leather" if key == "seat" else "interior", gap=.002, thick=.05, edge=.008)
    for dx in (-.075, .075):
        strip(f"{name}belt{dx}", [(x + dx, y + .66, z + .285), (x + dx * 1.1, y + .45, z + .21), (x + dx, y + .22, z + .125), (x + dx * .4, y + .14, z + .02)], (1, 0, 0), .045, "belt", depth=.005, depth_dir=(0, .4, -1))


def steering_wheel(at, tilt, part="steering"):
    """Built at the origin facing back, so the game can turn it; the empty 'steering' marks where it goes."""
    o = (0, 0, 0)
    ring = [(.172 + .0155 * math.cos(q * TAU / 10), .0155 * math.sin(q * TAU / 10)) for q in range(11)]
    lathe("ring", ring, o, "leather", part, axis="z", segments=44)
    lathe("ringmark", [(.172 + .0162 * math.cos(q * TAU / 10), .0162 * math.sin(q * TAU / 10)) for q in range(11)], o, "accent2", part, axis="z", segments=3, start=math.pi - .08, sweep=.16)
    box("boss", (.115, .095, .035), (0, -.005, -.012), "interior", part, edge=.014, segments=3)
    lathe("bossbadge", [(.018, .0), (.018, .008), (.0, .009)], o, "steel", part, axis="z", segments=20)
    for a, w in ((TAU * .25, .034), (-TAU * .25, .034), (0, .045)):
        box(f"arm{a}", (w, .115, .012), (.108 * math.sin(a), -.108 * math.cos(a), -.006), "steel" if a else "interior", part, rot=(0, 0, a), edge=.004)
    for side in (-1, 1):
        box(f"pad{side}", (.030, .040, .010), (side * .078, .008, .004), "rubber", part, edge=.004)
        box(f"button{side}", (.010, .010, .012), (side * .078, .016, .006), "amber" if side < 0 else "screen", part, edge=.002, segments=1)
        box(f"paddle{side}", (.045, .105, .005), (side * .115, .022, -.034), "accent", part, rot=(0, 0, side * -.15), edge=.004)
    tube("column", [(0, 0, -.02), (0, 0, -.20)], .030, "interior", part, sides=12, smooth_curve=False)
    c.EMPTIES["steering"] = (at, tilt)


def cockpit(driver_x, dash_z, dash_y, seat_z, floor_y, half_width, back_z):
    """Dash, binnacle, console, doors, seats, pedals. Everything a cockpit camera sees."""
    w = half_width
    # Dash: one swept form from door to door.
    rows = []
    for x in (0, w * .30, w * .62, w * .90, w):
        bow = .05 * (x / w) ** 2
        rows.append([(x, dash_y - .035, dash_z - .36 + bow * 2), (x, dash_y, dash_z - .24 + bow), (x, dash_y + .004, dash_z - .06 + bow), (x, dash_y - .022, dash_z + .02 + bow), (x, dash_y - .085, dash_z + bow), (x, dash_y - .15, dash_z + .035 + bow), (x, dash_y - .24, dash_z - .03 + bow)])
    panels, _ = cage(rows, lambda i, j: "top" if j < 3 else "face", crease_cols={3: .7, 4: .4, 5: .5}, level=2)
    for key, bm in panels.items():
        c.flip_to(bm, (0, .6, 1))
        panel("dash" + key, bm, "leather" if key == "top" else "interior", gap=.0015, thick=.02, edge=.004)
    strip("dashtrim", [(x, dash_y - .083, dash_z + .003 + .05 * (x / w) ** 2) for x in (-w * .95, -w * .6, -w * .3, 0, w * .3, w * .6, w * .95)], (0, 1, 0), .012, "accent2", depth=.006)
    # Binnacle with three dials behind the wheel.
    d = driver_x
    prism("binnacle", [(-.17, 0), (.17, 0), (.165, .055), (.11, .082), (-.11, .082), (-.165, .055)], .15, (d, dash_y - .035, dash_z - .13), "leather", rot=(-.12, 0, 0), edge=.012)
    box("cluster", (.29, .078, .006), (d, dash_y + .001, dash_z + .024), "rubber", rot=(-.12, 0, 0), edge=.004)
    for k, (dx, r) in enumerate(((0, .036), (-.092, .027), (.092, .027))):
        lathe(f"dial{k}", [(r, -.002), (r, .004), (r * .92, .005), (r * .90, .001)], (d + dx, dash_y + .002, dash_z + .028), "steel", axis="z", segments=30, rot=(-.12, 0, 0))
        for n in range(11):
            a = math.pi - 2.2 + n * .44
            box(f"tick{k}{n}", (.0018, r * .20, .001), (d + dx + r * .76 * math.sin(a), dash_y + .002 - r * .76 * math.cos(a), dash_z + .0295), "tail" if n > 8 else "screen", rot=(-.12, 0, a), edge=0)
        box(f"needle{k}", (.0022, r * .72, .0015), (d + dx + r * .3 * math.sin(2.4), dash_y + .002 - r * .3 * math.cos(2.4), dash_z + .0305), "tail", rot=(-.12, 0, 2.4), edge=0)
    # Centre screen, vents, switches.
    box("screenframe", (.255, .125, .014), (.02, dash_y - .018, dash_z + .022), "rubber", rot=(-.22, 0, 0), edge=.006)
    box("screenglass", (.232, .104, .003), (.02, dash_y - .017, dash_z + .0305), "screen", rot=(-.22, 0, 0), edge=.001, segments=1)
    for x in (-w * .88, -.15 + d * .0, .20, w * .88):
        for k in range(4):
            box(f"vent{x}{k}", (.085, .004, .016), (x, dash_y - .108 - k * .011, dash_z + .024 + .05 * (x / w) ** 2), "trim", rot=(.3, 0, 0), edge=.001, segments=1)
    for k in range(5):
        box(f"switch{k}", (.022, .012, .014), (-.036 + k * .028, dash_y - .165, dash_z + .042), "steel", edge=.003, segments=1)
    # Centre tunnel with shifter and handbrake.
    rows = [[(0, y, z), (.085, y, z), (.105, y - .03, z), (.115, floor_y, z)] for y, z in ((dash_y - .20, dash_z - .02), (floor_y + .27, dash_z + .12), (floor_y + .25, seat_z - .10), (floor_y + .29, seat_z + .14), (floor_y + .30, seat_z + .34))]
    panels, _ = cage(rows, lambda i, j: "tunnel", crease_cols={1: .6}, level=2)
    c.flip_to(panels["tunnel"], (0, 1, 0))
    panel("tunnel", panels["tunnel"], "interior", gap=0, thick=.01)
    y = floor_y + .262
    box("gate", (.075, .010, .10), (0, y + .004, dash_z + .24), "steel", edge=.003)
    tube("lever", [(0, y, dash_z + .24), (.004, y + .10, dash_z + .225)], .006, "steel", sides=8, smooth_curve=False)
    lathe("knob", [(0, -.024), (.014, -.022), (.021, -.004), (.020, .012), (.010, .022), (0, .023)], (.004, y + .118, dash_z + .223), "leather", segments=20)
    tube("handbrake", [(.045, y + .01, dash_z + .46), (.045, y + .055, dash_z + .33)], .012, "leather", sides=10, smooth_curve=False)
    for side in (-1, 1):
        # Door card with armrest and pull.
        rows = [[(side * (w + dx), y_, z) for dx, y_ in ((.02, floor_y + .02), (-.005, floor_y + .16), (-.045, floor_y + .30), (-.045, floor_y + .36), (.0, floor_y + .40), (.01, dash_y - .06))] for z in (dash_z - .20, dash_z + .10, seat_z, seat_z + .26, back_z)]
        panels, _ = cage(rows, lambda i, j: "arm" if j == 2 else "card", crease_cols={2: .6, 3: .6, 4: .4}, level=2, mirror=False)
        for key, bm in panels.items():
            c.flip_to(bm, (-side, 0, 0))
            panel(f"door{key}{side}", bm, "leather" if key == "arm" else "interior", gap=.0015, thick=.01, edge=.003)
        strip(f"doorpull{side}", [(side * (w - .050), floor_y + .43, seat_z - .20), (side * (w - .062), floor_y + .44, seat_z - .12), (side * (w - .050), floor_y + .43, seat_z - .04)], (0, 1, 0), .02, "belt", depth=.006, depth_dir=(-side, 0, 0))
        lathe(f"speaker{side}", [(.055, 0), (.055, .004), (0, .006)], (side * (w - .012), floor_y + .14, dash_z + .16), "metal", axis="z", segments=24, rot=(0, -side * math.pi / 2, 0))
        bucket_seat(f"seat{side}", side * abs(driver_x), floor_y + .02, seat_z)
    # Floor, pedals, bulkhead, mirror, roll hoop.
    box("cabinfloor", (w * 2, .02, back_z - dash_z + .75), (0, floor_y, (back_z + dash_z - .75) / 2), "rubber", edge=0)
    box("firewall", (w * 2, .42, .02), (0, floor_y + .20, dash_z - .55), "rubber", edge=0)
    box("bulkhead", (w * 2, dash_y - floor_y - .02, .02), (0, (dash_y + floor_y) / 2, back_z), "interior", edge=0)
    for k, dx in enumerate((-.10, .0, .095)):
        box(f"pedal{k}", (.055 if k != 2 else .045, .085 if k != 2 else .14, .008), (d + dx, floor_y + .10, dash_z - .34), "steel", rot=(.5, 0, 0), edge=.003)


def mirror_inside(y, z, x=0, scale=1, stem=True):
    if stem:
        tube("mirrorstem", [(x, y + .045, z - .03), (x, y + .012, z)], .006, "interior", sides=8, smooth_curve=False)
    box("mirrorback", (.215 * scale, .058 * scale, .022), (x, y - .012, z + .010), "interior", edge=.010 * scale, segments=3)
    box("mirrorface", (.200 * scale, .046 * scale, .002), (x, y - .012, z + .0225), "mirror", edge=.0005, segments=1)
