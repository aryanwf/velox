"""
Eight spectators in winter clothes. Plain Python. They face -Y here, which is +Z in the file.

_MASK.R = 1 on the jacket (and the matching hat), painted white: multiply it by a colour per instance.
_MASK.A grows towards raised hands, for a little life in the shader.
"""
import numpy as np

import glb
from solids import Shape, lin, unit

WHITE = np.array([1.0, 1.0, 1.0])
SKIN = [lin(226, 178, 152), lin(188, 132, 100), lin(236, 194, 172), lin(122, 82, 60)]
DENIM, DARK, OLIVE, SAND, PLUM = lin(52, 66, 92), lin(36, 38, 44), lin(72, 74, 52), lin(150, 128, 98), lin(84, 44, 70)
BOOT, GLOVE = lin(48, 36, 30), lin(40, 42, 48)
WOOL_RED, WOOL_CREAM, WOOL_TEAL = lin(176, 42, 40), lin(214, 204, 184), lin(36, 104, 108)

# Hands and elbows relative to the shoulder, for the right (+X) arm; the left is mirrored. x is outwards.
DOWN = ((0.09, 0.03, -0.29), (0.10, -0.05, -0.54))
POCKET = ((0.13, 0.07, -0.26), (-0.055, -0.095, -0.45))
PHONE = ((0.10, -0.20, -0.17), (-0.11, -0.41, 0.06))
UP = ((0.17, -0.06, 0.20), (0.21, -0.09, 0.47))
WAVE = ((0.22, -0.05, 0.10), (0.27, -0.12, 0.38))
FOLD = ((0.11, -0.05, -0.28), (-0.20, -0.21, -0.21))
MUG = ((0.10, -0.04, -0.28), (-0.05, -0.29, -0.13))
SHADE = ((0.20, -0.14, 0.02), (-0.04, -0.24, 0.25))

PEOPLE = [
    # name, height, girth, arms (right, left), hat, options
    ('watching', 1.78, 1.00, (DOWN, DOWN), 'beanie', dict(legs=DARK, skin=0, wool=None, turn=8, stance=0.12)),
    ('filming', 1.72, 0.95, (PHONE, PHONE), 'pompom', dict(legs=DENIM, skin=1, wool=WOOL_CREAM, scarf=WOOL_RED, prop='phone', stance=0.10)),
    ('cheering', 1.83, 1.04, (UP, UP), 'hood', dict(legs=OLIVE, skin=0, lean=-0.03, stance=0.17)),
    ('pockets', 1.88, 1.08, (POCKET, POCKET), 'beanie', dict(legs=DENIM, skin=3, wool=DARK, stance=0.13, step=0.06)),
    ('waving', 1.64, 0.92, (WAVE, DOWN), 'pompom', dict(legs=PLUM, skin=2, wool=WOOL_TEAL, scarf=WOOL_CREAM, coat=0.26, stance=0.09)),
    ('folded', 1.76, 1.10, (FOLD, FOLD), 'flaps', dict(legs=DARK, skin=0, wool=SAND, stance=0.15, beard=True)),
    ('mug', 1.60, 0.98, (MUG, POCKET), 'hood', dict(legs=DARK, skin=1, coat=0.34, prop='mug', stance=0.09, pack=True)),
    ('peering', 1.70, 0.96, (SHADE, POCKET), 'beanie', dict(legs=SAND, skin=2, wool=None, scarf=WOOL_TEAL, lean=0.07, step=0.16, stance=0.10, pack=True)),
]


def person(height, girth, arms, hat, legs, skin, wool=None, scarf=None, prop=None, stance=0.12, step=0.0, lean=0.0, turn=0.0, coat=0.0, pack=False, beard=False, low=False):
    s = Shape()
    body, limb = (6, 4) if low else (9, 6)
    k = height / 1.78
    skin = SKIN[skin]
    jacket = dict(recolour=1.0, rough=0.62)
    wool_mask = dict(rough=0.95) if wool is not None else dict(recolour=1.0, rough=0.95)
    wool = WHITE if wool is None else wool
    hip, chest = 0.93, 1.43
    bend = lambda z: np.array([0, -lean * max(0, z - 0.9) / 0.5, 0])

    for side in (-1, 1):
        y = step * side
        foot = np.array([side * stance, y, 0.0])
        knee = np.array([side * (0.10 + stance * 0.15), y * 0.6 - 0.035, 0.50])
        top = np.array([side * 0.080, 0, hip])
        points = [top, (top + knee) / 2 + [0, -0.012, 0], knee, foot + [0, 0.015, 0.26], foot + [0, 0.02, 0.15]]
        radii = np.array([0.096, 0.094, 0.074, 0.072, 0.078]) * girth
        if low:
            points, radii = [points[0], points[2], points[4]], radii[[0, 2, 4]]
        s.tube(points, radii, legs, limb, (False, False), rough=0.85)
        s.tube([foot + [0, 0.03, 0.24], foot + [0, 0.035, 0.06]], 0.076, BOOT, limb, (True, False), rough=0.7)
        toe = rot_z(side * 9)
        s.box(foot + toe @ np.array([0, -0.045, 0.055]), (0.115, 0.30, 0.11), BOOT, turn=toe, skip='z', taper=0.8, rough=0.7)

    # Jacket: hem, waist, chest, shoulders, collar.
    hem = hip - 0.10 - coat
    profile = [(hem, 0.205 + coat * 0.12, 0.155 + coat * 0.1), (hip + 0.04, 0.188, 0.140), (1.14, 0.182, 0.138), (1.32, 0.205, 0.145), (chest, 0.196, 0.118), (chest + 0.065, 0.105, 0.085), (chest + 0.115, 0.082, 0.082)]
    if low:
        profile = [profile[i] for i in (0, 2, 3, 4, 6)]
    points = [np.array([0, 0, z]) + bend(z) for z, _, _ in profile]
    s.tube(points, np.array([(a * girth, b * girth) for _, a, b in profile]), WHITE, body, (True, True), across=(1, 0, 0), **jacket)
    if not low:
        # Zip, and a shadow line at the hem.
        for z0, z1, d0, d1 in ((hem + 0.02, 1.14, 0.158 + coat * 0.1, 0.142), (1.14, 1.38, 0.142, 0.143)):
            s.quad([np.array([x, -d * girth * 1.03, z]) + bend(z) for x, z, d in ((-0.011, z0, d0), (0.011, z0, d0), (0.011, z1, d1), (-0.011, z1, d1))], DARK, rough=0.5)

    hands = []
    for side, (elbow, hand) in zip((1, -1), arms):
        mirror = np.array([side, 1, 1])
        a = np.array([side * 0.185 * girth, 0, chest - 0.035]) + bend(chest)
        e, h = a + np.array(elbow) * mirror, a + np.array(hand) * mirror
        if arms[0] is FOLD and side < 0:
            h, e = h + [0, -0.045, 0.045], e + [0, -0.01, 0.01]
        raised = 0.8 if hand[2] > 0.2 else 0.0
        inner = a + unit(np.array([side * -1.0, 0, 0.05])) * 0.05
        wrist = e + (h - e) * 0.84
        line = [inner, a + (e - a) * 0.25, e, wrist]
        first = len(s.pos)
        s.tube(line, np.array([0.080, 0.077, 0.063, 0.052]) * girth, WHITE, limb, (True, True), **jacket)
        s.mask[first][:, 3] = np.repeat([0, 0.1, 0.45, 0.9], limb) * raised
        if hand is not POCKET[1]:
            s.ball(h, (0.046, 0.046, 0.062), GLOVE if prop != 'phone' else skin, 0 if low else 1, rough=0.8, wind=raised)
        hands.append(h)

    neck = np.array([0, 0, chest + 0.10]) + bend(chest + 0.1)
    head = neck + [0, -0.018, 0.165]
    look = rot_z(turn)
    s.tube([neck - [0, 0, 0.04], head], 0.055, skin, limb, (False, False), rough=0.6)
    level = 0 if low else 1
    s.ball(head, (0.078, 0.094, 0.118), skin, level, turn=look, rough=0.55)
    if beard:
        s.ball(head + look @ np.array([0, -0.018, -0.052]), (0.072, 0.086, 0.076), lin(74, 52, 38), level, turn=look, rough=0.95)
    if not low:
        s.ball(head + look @ np.array([0, -0.096, -0.012]), (0.014, 0.018, 0.022), skin * 0.95, 0, rough=0.55)
        for side in (-1, 1):
            s.quad([head + look @ np.array([side * 0.032 + x, -0.0905, 0.012 + z]) for x, z in ((-0.013, -0.006), (0.013, -0.006), (0.013, 0.007), (-0.013, 0.007))], DARK * 0.6, rough=0.3)
    if hat == 'hood':
        tilt = head + look @ np.array([0, 0.035, 0.018])
        s.ball(tilt, (0.112, 0.118, 0.145), WHITE, level, turn=look, **jacket)
        s.ball(tilt + look @ np.array([0, -0.045, -0.002]), (0.098, 0.082, 0.128), lin(150, 140, 126), level, turn=look, rough=1.0)
        s.ball(head + look @ np.array([0, -0.042, -0.012]), (0.068, 0.075, 0.098), skin, level, turn=look, rough=0.55)
    else:
        cap = [(0.016, 0.094, 0.108), (0.055, 0.094, 0.109), (0.105, 0.073, 0.086), (0.140, 0.028, 0.034)]
        s.tube([head + look @ np.array([0, 0.012 + z * 0.12, z]) for z, _, _ in cap], np.array([(a, b) for _, a, b in cap]), wool, body, (False, True), across=look @ np.array([1.0, 0, 0]), **wool_mask)
        s.tube([head + look @ np.array([0, 0.012, 0.006]), head + look @ np.array([0, 0.018, 0.046])], np.array([(0.100, 0.115)] * 2), wool * 0.75, body, (True, True), across=look @ np.array([1.0, 0, 0]), **wool_mask)
        if hat == 'pompom':
            s.ball(head + look @ np.array([0, 0.03, 0.165]), (0.036, 0.036, 0.034), WHITE * 0.85, 0 if low else 1, rough=1.0)
        if hat == 'flaps':
            for side in (-1, 1):
                s.box(head + look @ np.array([side * 0.088, 0.015, -0.035]), (0.022, 0.085, 0.11), wool * 0.85, turn=look, rough=0.95)
    if scarf is not None:
        s.tube([neck + [0, 0, -0.035], neck + [0, -0.005, 0.045]], np.array([(0.105, 0.100), (0.092, 0.092)]), scarf, body, (True, True), across=(1, 0, 0), rough=0.95)
        if not low:
            s.box(neck + [0.045, -0.125, -0.14], (0.06, 0.025, 0.22), scarf * 0.9, turn=rot_z(0), rough=0.95)
    if prop == 'phone':
        middle = (hands[0] + hands[1]) / 2 + [0, -0.03, 0.045]
        s.box(middle, (0.155, 0.010, 0.078), DARK * 0.6, rough=0.15)
    if prop == 'mug':
        s.tube([hands[0] + [0, -0.04, -0.02], hands[0] + [0, -0.04, 0.085]], 0.038, WOOL_RED, limb, rough=0.3)
    if pack:
        s.box(np.array([0, 0.215 * girth, 1.18]) + bend(1.18), (0.29, 0.17, 0.42), WOOL_TEAL if scarf is None else OLIVE, taper=0.8, rough=0.8)
    for p in s.pos:
        p *= k
    return s


def rot_z(degrees):
    a = np.radians(degrees)
    return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])


def main():
    meshes = {}
    for name, height, girth, arms, hat, options in PEOPLE:
        for lod in (0, 1):
            meshes[f'{name}_{lod}'] = glb.weld(person(height, girth, arms, hat, low=bool(lod), **options).finish(65))
        a, b = meshes[f'{name}_0'], meshes[f'{name}_1']
        print(f'{name}: {len(a["tri"])} / {len(b["tri"])} triangles, {a["pos"][:, 2].max():.2f} m', flush=True)
    glb.write('spectators.glb', meshes)


if __name__ == '__main__':
    main()
