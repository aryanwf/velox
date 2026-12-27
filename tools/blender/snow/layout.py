"""Where the files go, and where everything sits in the branch atlas, in pixels from the top left."""
import os

WORLD = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../src/world'))
CONIFERS = os.path.join(WORLD, 'shared/conifers')  # trees, branch atlas, impostors: used by more than one map
SNOW = os.path.join(WORLD, 'snow/assets')  # boulders, roadside, spectators


def asset(name):
    """Full path of a finished file."""
    folder = CONIFERS if name.startswith(('trees', 'branches', 'impostors')) else SNOW
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, name)


SIZE = 2048
PAD = 12
PIXELS_PER_METRE = 385

# name: x, y, width, height
CELLS = {
    'long_a': (192, 0, 1024, 448),
    'long_b': (1216, 0, 832, 448),
    'snowed': (192, 448, 1024, 448),
    'broken': (1216, 448, 832, 448),
    'short_a': (192, 896, 624, 384),
    'short_b': (816, 896, 624, 384),
    'sprig': (1440, 896, 608, 384),
    'curtain': (192, 1280, 1024, 384),
    'top': (1216, 1280, 832, 384),
    'tier_a': (192, 1664, 928, 384),
    'tier_b': (1120, 1664, 928, 384),
}
# Repeats in V over the whole height; U runs from the lee side to the snowy side and is mirrored around the trunk.
BARK = (0, 0, 184, 2048)
BARK_METRES = 5.0

# Impostors: tree: x, y, cell width, cell height; eight cells side by side.
IMPOSTOR_SIZE = (2048, 1280)
IMPOSTORS = {
    'spruce_tall': (0, 0, 160, 512),
    'spruce_slim': (1280, 0, 96, 512),
    'spruce_mid': (0, 512, 160, 448),
    'snag': (1280, 512, 96, 448),
    'fir_wide': (0, 960, 192, 320),
    'young': (1536, 960, 64, 128),
}


def metres(name):
    """Length and width in metres of the part of a cell inside its padding."""
    _, _, w, h = CELLS[name]
    return (w - 2 * PAD) / PIXELS_PER_METRE, (h - 2 * PAD) / PIXELS_PER_METRE


def rect(name):
    """u0, v0, u1, v1 of the part inside the padding; V runs down, as in glTF."""
    x, y, w, h = CELLS[name]
    return (x + PAD) / SIZE, (y + PAD) / SIZE, (x + w - PAD) / SIZE, (y + h - PAD) / SIZE
