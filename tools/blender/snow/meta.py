"""Writes meta.ts next to the finished models: shared/conifers for the trees, snow/assets for the rest. No Blender."""
import os

import numpy as np

import glb
from impostor_layout import impostor_cells
from layout import CELLS, CONIFERS, SNOW, rect

HEAD = '// Written by tools/blender/snow/meta.py. Do not edit.'


def describe(const, file, levels_in_name=True):
    """Heights above the ground, radii from the vertical axis and full sizes in metres; nearest level first."""
    groups = {}
    for node, m in glb.read(file).items():
        name, lod = (node.rpartition('_')[0], int(node.rpartition('_')[2])) if levels_in_name else (node, 0)
        groups.setdefault(name, []).append((lod, node, m))
    lines = [f'export const {const} = {{']
    for name, levels in groups.items():
        levels.sort(key=lambda x: x[0])
        p = levels[0][2]['POSITION']
        size = ', '.join(f'{v:.2f}' for v in np.ptp(p, axis=0))
        lods = ', '.join(f"{{ node: '{node}', triangles: {len(m['tri'])} }}" for _, node, m in levels)
        lines.append(f"  {name}: {{ height: {p[:, 1].max():.2f}, radius: {np.hypot(p[:, 0], p[:, 2]).max():.2f}, size: [{size}], lods: [{lods}] }},")
    return [*lines, '} as const;', '']


def write(folder, lines):
    path = os.path.join(folder, 'meta.ts')
    with open(path, 'w', newline='\n') as f:
        f.write('\n'.join([HEAD, '', *lines]))
    print(f'{path}: {os.path.getsize(path) / 1024:.1f} KB')


def main():
    trees = describe('TREES', 'trees.glb')
    trees += ['/** Cell sizes in metres; cells: u0, v0, u1, v1 per view k, camera at (sin a, 0, cos a), a = k * 45 degrees. */', 'export const IMPOSTORS = {']
    for name, c in impostor_cells().items():
        cells = ', '.join('[' + ', '.join(f'{v:.6g}' for v in cell) + ']' for cell in c['cells'])
        trees.append(f"  {name}: {{ width: {c['width']:.3f}, height: {c['height']:.3f}, base: {c['base']:.3f}, cells: [{cells}] }},")
    trees += ['} as const;', '', '/** u0, v0, u1, v1 of each frond in the branch atlas; the stem runs along +U. */', 'export const FRONDS = {']
    trees += [f'  {name}: [{", ".join(f"{v:.6g}" for v in rect(name))}],' for name in CELLS]
    write(CONIFERS, [*trees, '} as const;', ''])
    write(SNOW, describe('BOULDERS', 'boulders.glb') + describe('ROADSIDE', 'roadside.glb', False) + describe('SPECTATORS', 'spectators.glb'))


main()
