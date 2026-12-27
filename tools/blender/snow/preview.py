"""
Blender: preview images in shots/blender/ (git-ignored), lit roughly as in the game.
  build.py preview, or: blender ... --python preview.py -- trees clump lods impostors boulders roadside spectators
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Vector

import glb
from layout import asset
from render import SHOTS, clear, mesh_object, require_gpu


def z_up(v):
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)


def foliage_material(albedo='branches_albedo.webp', packed='branches_packed.webp', cut=True):
    m = bpy.data.materials.new('foliage')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    new = nodes.new
    tex = new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(asset(albedo), check_existing=True)
    tex.image.alpha_mode = 'CHANNEL_PACKED'
    tint = new('ShaderNodeAttribute')
    tint.attribute_name = 'ao'
    normal = new('ShaderNodeAttribute')
    normal.attribute_name = 'soft'
    mul = new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY'
    links.new(tex.outputs['Color'], mul.inputs[0])
    links.new(tint.outputs['Vector'], mul.inputs[1])
    diffuse, back, mix = new('ShaderNodeBsdfDiffuse'), new('ShaderNodeBsdfTranslucent'), new('ShaderNodeMixShader')
    mix.inputs[0].default_value = 0.3
    for node in (diffuse, back):
        links.new(mul.outputs[0], node.inputs['Color'])
        links.new(normal.outputs['Vector'], node.inputs['Normal'])
    links.new(diffuse.outputs[0], mix.inputs[1])
    links.new(back.outputs[0], mix.inputs[2])
    alpha = new('ShaderNodeMath')
    alpha.operation = 'GREATER_THAN'
    alpha.inputs[1].default_value = 0.4
    links.new(tex.outputs['Alpha'], alpha.inputs[0])
    clear_, cut_, out = new('ShaderNodeBsdfTransparent'), new('ShaderNodeMixShader'), new('ShaderNodeOutputMaterial')
    links.new(alpha.outputs[0], cut_.inputs[0])
    links.new(clear_.outputs[0], cut_.inputs[1])
    links.new(mix.outputs[0], cut_.inputs[2])
    links.new(cut_.outputs[0], out.inputs[0])
    return m


def solid_material():
    m = bpy.data.materials.new('solid')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    attr = nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'ao'
    normal = nodes.new('ShaderNodeAttribute')
    normal.attribute_name = 'soft'
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.7
    links.new(attr.outputs['Vector'], bsdf.inputs['Base Color'])
    links.new(normal.outputs['Vector'], bsdf.inputs['Normal'])
    return m


def model(m, material, name='m'):
    attrs = {'soft': z_up(m['NORMAL'][:, :3])}
    if '_MASK' in m:
        paint = np.array([0.55, 0.06, 0.03])
        attrs['ao'] = m['COLOR_0'] * (1 + (paint - 1) * m['_MASK'][:, :1])
    elif 'TEXCOORD_0' in m:
        attrs['ao'] = np.repeat(m['COLOR_0'][:, :1], 3, 1)
        attrs['uv'] = m['TEXCOORD_0'] * [1, -1] + [0, 1]
    else:
        attrs['ao'] = m['COLOR_0'][:, :3]
    return mesh_object(name, {'pos': z_up(m['POSITION']), 'tri': m['tri']}, attrs, material)


def place(source, at, turn=0.0, size=1.0):
    ob = source.copy()
    ob.location, ob.rotation_euler, ob.scale = at, (0, 0, turn), (size,) * 3
    bpy.context.scene.collection.objects.link(ob)
    return ob


def stage(sun_azimuth, sun_height, sun_strength=4.0, sky=(0.36, 0.44, 0.58), strength=0.9, warm=(1, 0.80, 0.58), ground=True):
    """Sun azimuth in degrees: 0 is behind the subject for a camera looking along +Y."""
    clear()
    scene = require_gpu(64)
    scene.render.film_transparent = False
    scene.cycles.max_bounces = 4
    scene.cycles.transparent_max_bounces = 48
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 0
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 90
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    back = world.node_tree.nodes['Background']
    back.inputs[0].default_value = (*sky, 1)
    back.inputs[1].default_value = strength
    light = bpy.data.lights.new('sun', 'SUN')
    light.energy, light.color, light.angle = sun_strength, warm, 0.02
    ob = bpy.data.objects.new('sun', light)
    a, e = math.radians(sun_azimuth), math.radians(sun_height)
    towards = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
    ob.rotation_euler = towards.to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(ob)
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=900)
        m = bpy.data.materials.new('snow')
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.72, 0.76, 0.82, 1)
        bpy.context.object.data.materials.append(m)


def shoot(name, eye, target, lens, size):
    scene = bpy.context.scene
    data = bpy.data.cameras.new('cam')
    data.lens, data.sensor_fit, data.sensor_width = lens, 'HORIZONTAL', 36
    cam = bpy.data.objects.new('cam', data)
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = os.path.join(SHOTS, name + '.jpg')
    bpy.ops.render.render(write_still=True)
    print('preview', name, flush=True)


TREES = ('spruce_tall', 'spruce_mid', 'spruce_slim', 'fir_wide', 'young', 'snag')


def forest(lod, material, trees):
    out = {}
    for name in TREES:
        ob = model(trees[f'{name}_{lod}'], material, name)
        ob.location = (0, -500, 0)
        out[name] = ob
    return out


def trees():
    data = glb.read('trees.glb')
    stage(215, 28)
    source = forest(0, foliage_material(), data)
    for name, x in zip(TREES, (-17, -8.5, -1.5, 6, 12, 16.5)):
        place(source[name], (x, 0, 0))
    shoot('trees', (0, -46, 5), (0, 0, 11.2), 42, (1500, 1080))
    shoot('trees_near', (-10.5, -9, 1.9), (-11.5, 0, 4.2), 26, (1200, 900))


def clump():
    data = glb.read('trees.glb')
    stage(-14, 13, 6, sky=(0.62, 0.55, 0.52), strength=1.0, warm=(1, 0.74, 0.48))
    source = forest(0, foliage_material(), data)
    rng = np.random.default_rng(2)
    order = ('spruce_tall', 'spruce_mid', 'spruce_slim', 'spruce_tall', 'fir_wide', 'spruce_mid', 'spruce_slim', 'young')
    for k in range(34):
        side = -1 if k % 2 else 1
        y = k * 4.2 + rng.uniform(-2, 2)
        place(source[order[k % 8]], (side * (8.5 + rng.uniform(0, 9)), y, 0), rng.uniform(0, 6.28), rng.uniform(0.8, 1.12))
    place(source['snag'], (7.5, 16, 0))
    shoot('clump', (0, -16, 2.6), (0.5, 30, 7.4), 28, (900, 1200))


def lods():
    """The three levels at the size on screen (1080 lines, 55 degrees) where they swap."""
    data = glb.read('trees.glb')
    stage(200, 25)
    material = foliage_material()
    source = [forest(lod, material, data) for lod in range(3)]
    for t, name in enumerate(TREES):
        for lod in range(3):
            place(source[lod][name], (t * 27 + lod * 8 - 81, 0, 0), 0.6)
    lens = 36 / (2 * math.tan(math.radians(55) / 2)) * 1080 / 1080
    for distance, size in ((60, 0), (150, 0)):
        for part, (a, b) in enumerate(((0, 3), (3, 6))):
            x = (a + b - 1) / 2 * 27 + 8 - 81
            wide = int(1080 * 80 / (2 * math.tan(math.radians(55) / 2) * distance))
            data_lens = 36 * distance / 80
            shoot(f'lods_{distance}m_{part}', (x, -distance, 4), (x, 0, 11.5), data_lens, (wide, int(wide * 0.36)))


def impostors():
    """Mesh next to impostor, both from the front."""
    data = glb.read('trees.glb')
    import json
    cells = json.load(open(os.path.join(SHOTS, 'cache', 'impostors.json')))
    stage(200, 25)
    mesh = foliage_material()
    card = foliage_material('impostors_albedo.webp')
    source = forest(0, mesh, data)
    x = -44
    for name in TREES:
        c = cells[name]
        w, h, b = c['width'], c['height'], c['base']
        place(source[name], (x, 0, 0))
        x += 7.4
        u0, v0, u1, v1 = c['cells'][0]
        pos = np.array([[-w / 2, 0, b], [w / 2, 0, b], [w / 2, 0, b + h], [-w / 2, 0, b + h]]) + [x, 0, 0]
        mesh_object(name, {'pos': pos, 'tri': np.array([[0, 1, 2], [0, 2, 3]])},
                    {'soft': np.tile([0.0, -0.8, 0.6], (4, 1)), 'ao': np.ones((4, 3)), 'uv': np.array([[u0, 1 - v1], [u1, 1 - v1], [u1, 1 - v0], [u0, 1 - v0]])}, card)
        x += 7.4
    shoot('impostors_compare', (-2, -160, 5), (-2, 0, 11), 60, (1100, 420))


def row(file, name, gap, lens, eye, per_row=99, select=None):
    data = glb.read(file)
    stage(215, 30, 3.5)
    material = solid_material()
    x, y, last = 0.0, 0.0, 0.0
    items = [(k, m) for k, m in data.items() if not select or select(k)]
    for n, (k, m) in enumerate(items):
        if n and n % per_row == 0:
            last, x, y = max(last, x), 0.0, y + eye[3]
        lo, hi = m['POSITION'][:, 0].min(), m['POSITION'][:, 0].max()
        ob = model(m, material, k)
        ob.location = (x - lo, y, 0)
        x += hi - lo + gap
    width = max(last, x) - gap
    distance = width * lens / 36 * 1.06
    shoot(name, (width / 2 + eye[0], -distance, eye[1]), (width / 2, y / 2, eye[2]), lens, (1500, 850))


def boulders():
    row('boulders.glb', 'boulders', 0.7, 50, (0, 5, 0.6, 6), 5)


def roadside():
    large = ('gate_start', 'gate_finish', 'lighthouse', 'jetty', 'boat_a', 'boat_b')
    row('roadside.glb', 'roadside_a', 0.8, 50, (0, 4.5, 1.5, 6), 8, lambda k: k not in large and not k.startswith('birch'))
    row('roadside.glb', 'roadside_large', 2.0, 50, (0, 3, 3, 6), 3, lambda k: k in large and k != 'gate_finish')
    row('roadside.glb', 'roadside_birch', 1.0, 50, (0, 3, 3, 6), 8, lambda k: k.startswith('birch'))


def spectators():
    row('spectators.glb', 'spectators', 0.35, 50, (0, 1.7, 0.9, 3), 8, lambda k: k.endswith('_0'))


if __name__ == '__main__':
    wanted = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for step in wanted or ('trees', 'clump', 'lods', 'impostors', 'boulders', 'roadside', 'spectators'):
        globals()[step]()
