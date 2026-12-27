"""
Blender: eight views of every tree, unlit, into shots/blender/cache/impostors.npz.

View k: the camera stands at (sin a, 0, cos a) from the tree in glTF axes, a = k * 45 degrees, and looks level.
Albedo includes the vertex occlusion. Normals are in tree space (glTF axes), not in view space.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Matrix

import glb
from impostor_layout import VIEWS, impostor_cells
from layout import IMPOSTOR_SIZE, IMPOSTORS, asset
from preview import z_up
from render import CACHE, clear, mesh_object, ortho_camera, render_array, require_gpu


def material():
    m = bpy.data.materials.new('flat')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(asset('branches_albedo.webp'))
    tex.image.alpha_mode = 'CHANNEL_PACKED'
    ao, normal = nodes.new('ShaderNodeAttribute'), nodes.new('ShaderNodeAttribute')
    ao.attribute_name, normal.attribute_name = 'ao', 'code'
    mul, pick = nodes.new('ShaderNodeVectorMath'), nodes.new('ShaderNodeMix')
    mul.operation = 'MULTIPLY'
    links.new(tex.outputs['Color'], mul.inputs[0])
    links.new(ao.outputs['Vector'], mul.inputs[1])
    pick.data_type = 'VECTOR'
    links.new(mul.outputs[0], pick.inputs[4])
    links.new(normal.outputs['Vector'], pick.inputs[5])
    cut = nodes.new('ShaderNodeMath')
    cut.operation = 'GREATER_THAN'
    cut.inputs[1].default_value = 0.4
    links.new(tex.outputs['Alpha'], cut.inputs[0])
    glow, hole, mix, out = (nodes.new(k) for k in ('ShaderNodeEmission', 'ShaderNodeBsdfTransparent', 'ShaderNodeMixShader', 'ShaderNodeOutputMaterial'))
    links.new(pick.outputs[1], glow.inputs[0])
    links.new(cut.outputs[0], mix.inputs[0])
    links.new(hole.outputs[0], mix.inputs[1])
    links.new(glow.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs[0])
    return m, pick.inputs[0]


def main():
    require_gpu(64)
    trees = glb.read('trees.glb')
    width, height = IMPOSTOR_SIZE
    albedo, normal, cells, meta = np.zeros((height, width, 4), 'f4'), np.zeros((height, width, 3), 'f4'), [], impostor_cells()
    for name, (x, y, w, h) in IMPOSTORS.items():
        clear()
        m = trees[f'{name}_0']
        pos = z_up(m['POSITION'])
        size, base = meta[name]['metre'], meta[name]['base']
        shader, switch = material()
        ob = mesh_object(name, {'pos': pos, 'tri': m['tri']}, {
            'ao': np.repeat(m['COLOR_0'][:, :1], 3, 1), 'code': m['NORMAL'][:, :3] * 0.5 + 0.5, 'uv': m['TEXCOORD_0'] * [1, -1] + [0, 1]}, shader)
        for k in range(VIEWS):
            copy = ob if k == 0 else ob.copy()
            copy.location = ((k - (VIEWS - 1) / 2) * w * size, 0, 0)
            copy.rotation_euler = (0, 0, -k * 2 * math.pi / VIEWS)
            if k:
                bpy.context.scene.collection.objects.link(copy)
        ortho_camera(Matrix.Translation((0, -50, base + h * size / 2)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), VIEWS * w * size)
        area = (slice(y, y + h), slice(x, x + VIEWS * w))
        for passed in (0, 1):
            switch.default_value = passed
            image = render_array(VIEWS * w, h)
            colour = image[..., :3] / np.maximum(image[..., 3:], 1e-4)
            if passed:
                normal[area] = colour
            else:
                albedo[area] = np.dstack([colour, image[..., 3]])
        cells += [(x + k * w, y, w, h) for k in range(VIEWS)]
        print(f'{name}: {1 / size:.0f} pixels per metre, coverage {albedo[area][..., 3].mean():.2f}', flush=True)
    np.savez(os.path.join(CACHE, 'impostors.npz'), albedo=albedo.astype('f2'), normal=normal.astype('f2'), cells=np.array(cells))
    with open(os.path.join(CACHE, 'impostors.json'), 'w') as f:
        json.dump(meta, f)


main()
