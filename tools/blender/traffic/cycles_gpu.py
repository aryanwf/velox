"""Everything Cycles does here runs on the NVIDIA card: occlusion, lamp spill, previews."""
import time

import bpy
import numpy as np


def require_gpu(samples):
    """The only way into Cycles. Stops when there is no such device; the CPU is never used instead."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX' and 'NVIDIA' in d.name
    active = [d.name for d in prefs.devices if d.use]
    if not active or any(d.use for d in prefs.devices if d.type == 'CPU'):
        raise SystemExit(f'No OptiX GPU for Cycles; found {[(d.name, d.type) for d in prefs.devices]}')
    scene.cycles.device = 'GPU'
    scene.cycles.samples = samples
    print('CYCLES GPU ONLY:', active, flush=True)
    return scene


def _emitter(name, color, strength):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    glow, out = nodes.new('ShaderNodeEmission'), nodes.new('ShaderNodeOutputMaterial')
    glow.inputs[0].default_value = (*color, 1)
    glow.inputs[1].default_value = strength
    links.new(glow.outputs[0], out.inputs[0])
    return m, glow


def _occlusion_material(reach, short):
    m, glow = _emitter('occlusion', (1, 1, 1), 1)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    rgb = nodes.new('ShaderNodeCombineColor')
    for slot, distance in ((0, reach), (1, short)):
        ao = nodes.new('ShaderNodeAmbientOcclusion')
        ao.samples = 64
        ao.inputs['Distance'].default_value = distance
        links.new(ao.outputs['AO'], rgb.inputs[slot])
    links.new(rgb.outputs[0], glow.inputs[0])
    return m


def bake_vertices(pos, nor, index, lamp, pod, reach, ground, spill=True):
    """
    Per vertex: occlusion over `reach`, occlusion over 0.2 m, light from the tail lamps, light from the pods.
    lamp, pod: masks over the triangles that shine.
    """
    start = time.time()
    scene = require_gpu(1)
    scene.cycles.use_denoising = False
    me = bpy.data.meshes.new('bake')
    me.vertices.add(len(pos))
    me.vertices.foreach_set('co', pos.astype('f4').ravel())
    me.loops.add(len(index))
    me.loops.foreach_set('vertex_index', index.astype('i4'))
    me.polygons.add(len(index) // 3)
    me.polygons.foreach_set('loop_start', np.arange(0, len(index), 3, dtype='i4'))
    me.update(calc_edges=True)
    me.shade_smooth()
    me.attributes.new('custom_normal', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', nor.astype('f4').ravel())
    layer = me.color_attributes.new('bake', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = layer
    ob = bpy.data.objects.new('bake', me)
    scene.collection.objects.link(ob)
    floor = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=40)
        floor = bpy.context.object
        road = bpy.data.materials.new('road')
        road.use_nodes = True
        road.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.12, 0.12, 1)
        floor.data.materials.append(road)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    scene.render.bake.target = 'VERTEX_COLORS'

    def run(kind, **options):
        bpy.ops.object.bake(type=kind, target='VERTEX_COLORS', **options)
        out = np.empty(len(pos) * 4, 'f4')
        me.color_attributes['bake'].data.foreach_get('color', out)
        return out.reshape(-1, 4)

    me.materials.append(_occlusion_material(reach, 0.2))
    ao = run('EMIT').copy()
    light = np.zeros((len(pos), 4), 'f4')
    if spill:
        white = bpy.data.materials.new('white')
        white.use_nodes = True
        bsdf = white.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (0.8, 0.8, 0.8, 1)
        bsdf.inputs['Roughness'].default_value = 1
        me.materials.clear()
        for m in (white, _emitter('lamp', (1, 0, 0), 10)[0], _emitter('pod', (0, 0, 1), 10)[0]):
            me.materials.append(m)
        me.polygons.foreach_set('material_index', np.where(lamp, 1, np.where(pod, 2, 0)).astype('i4'))
        me.update()
        scene.cycles.samples = 256
        scene.cycles.max_bounces = 2
        if not scene.world:
            scene.world = bpy.data.worlds.new('dark')
        scene.world.use_nodes = True
        scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0
        light = run('DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    bpy.data.objects.remove(ob)
    if floor:
        bpy.data.objects.remove(floor)
    print(f'   baked {len(pos)} vertices in {time.time() - start:.1f} s: occlusion {ao[:, 0].mean():.2f}, lamps {light[:, 0].mean():.3f} max {light[:, 0].max():.1f}, pods {light[:, 2].mean():.3f}', flush=True)
    return ao[:, 0], ao[:, 1], light[:, 0], light[:, 2]
