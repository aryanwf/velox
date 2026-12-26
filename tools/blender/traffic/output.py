"""Writes the finished arrays as a quantised GLB, and renders preview images."""
import json
import math
import struct

import bpy
import numpy as np
from mathutils import Vector

from cycles_gpu import require_gpu
from kit import PALETTE

NAMES = list(PALETTE)


def _tables():
    rgb = np.array([[(c[0] >> s) & 255 for s in (16, 8, 0)] for c in PALETTE.values()], 'f4') / 255
    rest = np.array([c[1:] for c in PALETTE.values()], 'f4')
    return rgb, rest


def write_glb(path, meshes):
    """
    meshes: {name: arrays from kit.finish}. Per vertex, 24 bytes:
      POSITION  int16 x3, scaled by the node
      NORMAL    int16 x3, normalised
      _LAMPS    int16, light from the tail lamps: sqrt, 1 = 4
      _PODS      int16, light from the pods: same
      _COL      uint8 x4: sRGB colour, paint mask
      _MAT      uint8 x4: roughness, metalness, ambient occlusion, kind (integer x 20)
    """
    rgb, rest = _tables()
    blob, views, accessors, gltf_meshes, nodes = bytearray(), [], [], [], []

    def view(data, target, stride=None):
        while len(blob) % 4:
            blob.append(0)
        entry = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target}
        if stride:
            entry['byteStride'] = stride
        blob.extend(data)
        views.append(entry)
        return len(views) - 1

    # One scale per file, so that all levels of detail can use the same instance matrices.
    scale = max(float(np.abs(m['pos']).max()) for m in meshes.values())
    for name, m in meshes.items():
        p = np.stack([m['pos'][:, 0], m['pos'][:, 2], -m['pos'][:, 1]], 1)
        n = np.stack([m['nor'][:, 0], m['nor'][:, 2], -m['nor'][:, 1]], 1)
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        count = len(p)
        buf = np.zeros(count, dtype=[('p', '<i2', 3), ('_a', '<i2'), ('n', '<i2', 3), ('_b', '<i2'), ('c', 'u1', 4), ('m', 'u1', 4)])
        buf['p'] = np.round(p / scale * 32767)
        buf['n'] = np.round(n * 32767)
        buf['_a'] = np.round(np.sqrt(np.clip(m['lamps'] / 4, 0, 1)) * 32767)
        buf['_b'] = np.round(np.sqrt(np.clip(m['pods'] / 4, 0, 1)) * 32767)
        buf['c'][:, :3] = np.round(rgb[m['mat']] * 255)
        buf['c'][:, 3] = np.round(rest[m['mat'], 0] * 255)
        buf['m'][:, 0] = np.round(rest[m['mat'], 1] * 255)
        buf['m'][:, 1] = np.round(rest[m['mat'], 2] * 255)
        buf['m'][:, 2] = np.round(np.clip(m['ao'], 0, 1) * 255)
        buf['m'][:, 3] = rest[m['mat'], 3] * 20
        v = view(buf.tobytes(), 34962, 24)
        short = count < 65536
        i = view(m['index'].astype('<u2' if short else '<u4').tobytes(), 34963)
        base = len(accessors)
        q = buf['p'].astype(float) / 32767
        accessors.extend([
            {'bufferView': v, 'byteOffset': 0, 'componentType': 5122, 'normalized': True, 'count': count, 'type': 'VEC3', 'min': q.min(0).tolist(), 'max': q.max(0).tolist()},
            {'bufferView': v, 'byteOffset': 8, 'componentType': 5122, 'normalized': True, 'count': count, 'type': 'VEC3'},
            {'bufferView': v, 'byteOffset': 16, 'componentType': 5121, 'normalized': True, 'count': count, 'type': 'VEC4'},
            {'bufferView': v, 'byteOffset': 20, 'componentType': 5121, 'normalized': True, 'count': count, 'type': 'VEC4'},
            {'bufferView': v, 'byteOffset': 6, 'componentType': 5122, 'normalized': True, 'count': count, 'type': 'SCALAR'},
            {'bufferView': v, 'byteOffset': 14, 'componentType': 5122, 'normalized': True, 'count': count, 'type': 'SCALAR'},
            {'bufferView': i, 'componentType': 5123 if short else 5125, 'count': len(m['index']), 'type': 'SCALAR'},
        ])
        gltf_meshes.append({'name': name, 'primitives': [{
            'attributes': {'POSITION': base, 'NORMAL': base + 1, '_COL': base + 2, '_MAT': base + 3, '_LAMPS': base + 4, '_PODS': base + 5}, 'indices': base + 6}]})
        nodes.append({'name': name, 'mesh': len(gltf_meshes) - 1, 'scale': [scale] * 3})
    doc = {
        'asset': {'version': '2.0', 'generator': 'tools/blender/traffic'},
        'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': gltf_meshes, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    blob.extend(b'\0' * (-len(blob) % 4))
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)))
        f.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
        f.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))


# ---------- preview ----------

def _material(transparent):
    mat = bpy.data.materials.new('preview')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    for attr, socket in (('base', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic'), ('emit', 'Emission Color')):
        node = nt.nodes.new('ShaderNodeAttribute')
        node.attribute_name = attr
        nt.links.new(node.outputs['Color' if attr in ('base', 'emit') else 'Fac'], bsdf.inputs[socket])
    bsdf.inputs['Emission Strength'].default_value = 1
    coat = nt.nodes.new('ShaderNodeAttribute')
    coat.attribute_name = 'coat'
    nt.links.new(coat.outputs['Fac'], bsdf.inputs['Coat Weight'])
    if transparent:
        bsdf.inputs['Alpha'].default_value = 0.5
    return mat


def preview_object(m, paint, transparent=False, clay=False):
    rgb, rest = _tables()
    lin = lambda c: np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    paint = lin(np.array([(paint >> s) & 255 for s in (16, 8, 0)], 'f4') / 255)
    color = lin(rgb[m['mat']])
    mask = rest[m['mat'], 0:1]
    base = np.where(mask > 0, paint * mask, color)
    kind = rest[m['mat'], 3]
    gain = np.select([kind == 1, kind == 2, kind == 3, kind == 4, kind == 5, kind == 6, kind == 8, kind == 9], [6, 2, 3, 3, 3, 1, 0.8, 1], 0)
    if clay:
        base, gain = np.full_like(color, 0.5), gain * 0
    ao = m['ao'][:, None]
    me = bpy.data.meshes.new('p')
    me.from_pydata([tuple(v) for v in m['pos']], [], m['index'].reshape(-1, 3).tolist())
    me.shade_smooth()

    def attr(name, values, kind_):
        a = me.attributes.new(name, kind_, 'POINT')
        a.data.foreach_set('color' if kind_ == 'FLOAT_COLOR' else 'value', np.asarray(values, 'f4').ravel())

    ones = np.ones((len(base), 1))
    attr('base', np.concatenate([base * (0.25 + 0.75 * ao), ones], 1), 'FLOAT_COLOR')
    attr('emit', np.concatenate([color * gain[:, None], ones], 1), 'FLOAT_COLOR')
    attr('rough', np.full(len(base), 0.5) if clay else rest[m['mat'], 1], 'FLOAT')
    attr('metal', rest[m['mat'], 2] * (0 if clay else 1), 'FLOAT')
    attr('coat', mask[:, 0] * (0 if clay else 1), 'FLOAT')
    free = me.attributes.new('custom_normal', 'FLOAT_VECTOR', 'POINT')
    free.data.foreach_set('vector', np.asarray(m['nor'], 'f4').ravel())
    me.materials.append(_material(transparent))
    ob = bpy.data.objects.new('p', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


VIEWS = {
    'rear': (28, 9), 'rear34': (38, 13), 'side': (90, 6), 'front34': (142, 12), 'back': (0, 8), 'top': (30, 48), 'chase': (12, 14),
}


def setup_scene(width=720, height=420):
    scene = require_gpu(48)
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 0.3
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.20, 0.25, 0.31, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.7

    def area(at, target, size, energy, color):
        light = bpy.data.lights.new('a', 'AREA')
        light.shape, light.size, light.size_y, light.energy, light.color = 'RECTANGLE', size[0], size[1], energy, color
        ob = bpy.data.objects.new('a', light)
        ob.location = at
        ob.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(ob)

    for y in (-12, -4, 4, 12):
        for x in (-5, 5):
            area((x, y, 8), (x * 0.4, y, 0), (0.5, 3), 260, (1, 0.86, 0.66))
    area((0, -14, 6), (0, 0, 1), (8, 3), 260, (0.8, 0.9, 1))
    bpy.ops.mesh.primitive_plane_add(size=80)
    ground = bpy.context.object
    mat = bpy.data.materials.new('ground')
    mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.03, 0.032, 0.035, 1)
    b.inputs['Roughness'].default_value = 0.35
    ground.data.materials.append(mat)


def render(path, size, view, closeness=1.0):
    scene = bpy.context.scene
    az, el = (math.radians(a) for a in VIEWS[view])
    length, width, height = size
    span = max(height * 1.75, abs(math.sin(az)) * length + abs(math.cos(az)) * width)
    distance = (span * 1.75 + 1.4) / closeness
    target = Vector((0, 0, height * 0.48))
    direction = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam = bpy.data.objects.get('cam')
    if not cam:
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        scene.collection.objects.link(cam)
        scene.camera = cam
        cam.data.lens = 50
    cam.location = target + direction * distance
    cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
