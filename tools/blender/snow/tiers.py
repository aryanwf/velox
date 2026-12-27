"""
Blender: the two tier images of the atlas, for LOD2: slices of the finished LOD0 tree seen from the side.
Made from the same cards as the tree itself, so the levels match. Writes shots/blender/cache/tiers.npz.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Matrix

from layout import CELLS, PAD, asset
from render import CACHE, clear, mesh_object, ortho_camera, render_array, require_gpu
from trees import SPECS, Mesh, Tree

SLICES = {'tier_a': (3.2, 0.3), 'tier_b': (4.6, 2.1)}  # height in the tree, turn


def material(attribute=None, image=None):
    m = bpy.data.materials.new('flat')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()

    def texture(name):
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(asset(name), check_existing=True)
        t.image.alpha_mode = 'CHANNEL_PACKED'
        if 'albedo' not in name:
            t.image.colorspace_settings.name = 'Non-Color'
        return t

    cut, glow, hole, mix, out = (nodes.new(k) for k in ('ShaderNodeMath', 'ShaderNodeEmission', 'ShaderNodeBsdfTransparent', 'ShaderNodeMixShader', 'ShaderNodeOutputMaterial'))
    if attribute:
        source = nodes.new('ShaderNodeAttribute')
        source.attribute_name = attribute
        links.new(source.outputs['Vector'], glow.inputs[0])
    else:
        links.new(texture(image).outputs['Color'], glow.inputs[0])
    cut.operation = 'GREATER_THAN'
    cut.inputs[1].default_value = 0.4
    links.new(texture('branches_albedo.webp').outputs['Alpha'], cut.inputs[0])
    links.new(cut.outputs[0], mix.inputs[0])
    links.new(hole.outputs[0], mix.inputs[1])
    links.new(glow.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs[0])
    return m


def main():
    require_gpu(64)
    out = {}
    tree = Tree('spruce_tall', SPECS['spruce_tall'])
    for name, (low, turn) in SLICES.items():
        clear()
        _, _, w, h = CELLS[name]
        mesh = Mesh()
        radius = float(tree.reach(low + 0.5))
        wide = 2 * radius * 1.04 * w / (w - 2 * PAD)
        tall = wide * h / w
        for b in tree.branches:
            if low <= b['z'] < low + tall * 0.40:
                line = tree.card(mesh, b, 4, 3)
                if b['curtain'] < 0.62:
                    tree.curtain(mesh, b, line, 3)
        m = mesh.done()
        c, s = math.cos(turn), math.sin(turn)
        spin = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        pos, nor = m['pos'] @ spin.T, m['nor'] @ spin.T
        bottom, top = np.percentile(pos[:, 2], (1, 99))
        shade = np.stack([nor[:, 0], nor[:, 2], np.maximum(-nor[:, 1], 0.15)], 1) * 0.5 + 0.5
        ob = mesh_object(name, {'pos': pos, 'tri': m['tri']}, {'nor': shade, 'uv': m['uv'] * [1, -1] + [0, 1]}, material(image='branches_albedo.webp'))
        ortho_camera(Matrix.Translation((0, -50, (bottom + top) / 2)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), wide)
        for key, options in (('albedo', dict(image='branches_albedo.webp')), ('normal', dict(attribute='nor')), ('packed', dict(image='branches_packed.webp'))):
            ob.data.materials[0] = material(**options)
            image = render_array(w, h)
            colour = image[..., :3] / np.maximum(image[..., 3:], 1e-4)
            out[f'{name}_{key}'] = np.dstack([colour, image[..., 3]]) if key == 'albedo' else colour
        print(f'{name}: {wide:.2f} x {tall:.2f} m, branches fill {top - bottom:.2f} m, coverage {out[f"{name}_albedo"][..., 3].mean():.2f}', flush=True)
    np.savez(os.path.join(CACHE, 'tiers.npz'), **out)


main()
