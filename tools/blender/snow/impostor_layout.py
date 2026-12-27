"""Size in metres and texture coordinates of the impostor cells, from trees.glb. Shared by impostors.py and meta.py."""
import numpy as np

import glb
from layout import IMPOSTOR_SIZE, IMPOSTORS

VIEWS = 8
EDGE = 5  # empty pixels around the tree


def impostor_cells():
    trees, out = glb.read('trees.glb'), {}
    width, height = IMPOSTOR_SIZE
    for name, (x, y, w, h) in IMPOSTORS.items():
        pos = trees[f'{name}_0']['POSITION']
        top, radius = float(pos[:, 1].max()), float(np.hypot(pos[:, 0], pos[:, 2]).max())
        below = 0.02 * top
        metre = max((top + below) / (h - 2 * EDGE), 2 * radius / (w - 2 * EDGE))  # metres per pixel
        out[name] = {'metre': metre, 'width': w * metre, 'height': h * metre, 'base': -below - EDGE * metre,
                     'cells': [[(x + k * w) / width, y / height, (x + (k + 1) * w) / width, (y + h) / height] for k in range(VIEWS)]}
    return out
