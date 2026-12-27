"""Blender: renders every frond of the atlas from above, unlit, into shots/blender/cache/atlas.npz. The tiers follow in tiers.py."""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Matrix

import fronds
from render import CACHE, clear, mesh_object, ortho_camera, render_array, require_gpu
from layout import CELLS, PAD, PIXELS_PER_METRE, SIZE, metres

SAMPLES = 64


def flat_material():
    """Emission of a vertex attribute; `occlude` multiplies red by ambient occlusion."""
    m = bpy.data.materials.new('flat')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    attr = nodes.new('ShaderNodeAttribute')
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 8
    ao.inputs['Distance'].default_value = 0.16
    blend = nodes.new('ShaderNodeMix')
    blend.data_type = 'FLOAT'
    blend.inputs[2].default_value = 1
    links.new(ao.outputs['AO'], blend.inputs[3])
    tint = nodes.new('ShaderNodeCombineColor')
    tint.inputs[1].default_value = tint.inputs[2].default_value = 1
    links.new(blend.outputs[0], tint.inputs[0])
    times = nodes.new('ShaderNodeVectorMath')
    times.operation = 'MULTIPLY'
    links.new(attr.outputs['Vector'], times.inputs[0])
    links.new(tint.outputs[0], times.inputs[1])
    glow, out = nodes.new('ShaderNodeEmission'), nodes.new('ShaderNodeOutputMaterial')
    links.new(times.outputs[0], glow.inputs[0])
    links.new(glow.outputs[0], out.inputs[0])
    return m, attr, blend.inputs[0]


def build(name):
    length, width = metres(name)
    half = width / 2
    if name == 'long_a':
        return fronds.frond(11, length, half * 1.2, 32, 0.35, angle=(64, 34), peak=0.34, fit=half)
    if name == 'long_b':
        return fronds.frond(23, length, half * 1.18, 26, 0.32, angle=(66, 40), peak=0.4, fit=half)
    if name == 'snowed':
        return fronds.frond(37, length, half * 1.15, 31, 0.49, angle=(60, 34), peak=0.3, fit=half)
    if name == 'broken':
        return fronds.frond(41, length, half * 1.15, 24, 0.36, angle=(64, 42), keep=0.62, cut=0.84, fit=half)
    if name == 'short_a':
        return fronds.frond(53, length, half * 1.12, 19, 0.34, angle=(62, 38), fit=half)
    if name == 'short_b':
        return fronds.frond(61, length, half * 1.1, 18, 0.29, angle=(58, 34), keep=0.88, fit=half)
    if name == 'sprig':
        return fronds.frond(71, length, half * 0.75, 15, 0.38, angle=(50, 30), keep=0.85, sub=0.3, fit=half)
    if name == 'curtain':
        f = fronds.frond(83, length, width * 0.95, 34, 0.3, angle=(82, 60), one_side=True, sub=0.3, peak=0.35)
        f['pos'][:, 1] += half - 0.07
        return f
    return fronds.frond(97, length, half * 0.62, 17, 0.38, angle=(58, 30), keep=0.9, sub=0.22, peak=0.2, fit=half)


def main():
    require_gpu(SAMPLES)
    out = {k: np.zeros((SIZE, SIZE, n), 'f4') for k, n in (('albedo', 4), ('normal', 3), ('packed', 3))}
    only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name, (x, y, w, h) in CELLS.items():
        if name.startswith('tier') or (only and name not in only):
            continue
        start = time.time()
        clear()
        geo = build(name)
        material, attr, occlude = flat_material()
        mesh_object(name, geo, {'col': geo['col'], 'nor': geo['nor'] * 0.5 + 0.5, 'mat': geo['mat']}, material)
        length = metres(name)[0]
        ortho_camera(Matrix.Translation((length / 2, 0, 20)), w / PIXELS_PER_METRE)
        area = (slice(y, y + h), slice(x, x + w))
        for key, source in (('albedo', 'col'), ('normal', 'nor'), ('packed', 'mat')):
            attr.attribute_name = source
            occlude.default_value = 1 if key == 'packed' else 0
            image = render_array(w, h)
            colour = image[..., :3] / np.maximum(image[..., 3:], 1e-4)
            out[key][area] = np.dstack([colour, image[..., 3]]) if key == 'albedo' else colour
        cover = out['albedo'][area][..., 3]
        edge = max(cover[:4].max(), cover[-4:].max(), cover[:, -4:].max())
        print(f'{name}: {len(geo["tri"])} triangles, coverage {cover.mean():.2f}, snow {(out["packed"][area][..., 2] * cover).sum() / cover.sum():.2f}, edge {edge:.2f}, {time.time() - start:.1f} s', flush=True)
    np.savez(os.path.join(CACHE, 'atlas.npz'), **{k: v.astype('f2') for k, v in out.items()})


main()
