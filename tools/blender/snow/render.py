"""Cycles on the NVIDIA card only, and flat (unlit) passes read back as arrays."""
import os

import bpy
import numpy as np

CACHE = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../shots/blender/cache'))
SHOTS = os.path.dirname(CACHE)
os.makedirs(CACHE, exist_ok=True)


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
    scene.cycles.use_adaptive_sampling = False
    print('CYCLES GPU ONLY:', active, flush=True)
    return scene


def clear():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    for pool in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for item in list(pool):
            pool.remove(item)


def mesh_object(name, geo, attrs, material=None):
    """attrs: {name: (n, 3) or (n, 2) array}, per vertex. `uv` becomes a UV layer."""
    me = bpy.data.meshes.new(name)
    tris = np.asarray(geo['tri'], 'i4')
    me.vertices.add(len(geo['pos']))
    me.vertices.foreach_set('co', np.asarray(geo['pos'], 'f4').ravel())
    me.loops.add(tris.size)
    me.loops.foreach_set('vertex_index', tris.ravel())
    me.polygons.add(len(tris))
    me.polygons.foreach_set('loop_start', np.arange(0, tris.size, 3, dtype='i4'))
    me.update(calc_edges=True)
    me.shade_smooth()
    for key, value in attrs.items():
        if key == 'uv':
            me.uv_layers.new(name='uv').data.foreach_set('uv', np.asarray(value, 'f4')[tris.ravel()].ravel())
        else:
            me.attributes.new(key, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.asarray(value, 'f4').ravel())
    if material:
        me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def ortho_camera(matrix, width):
    data = bpy.data.cameras.new('cam')
    data.type = 'ORTHO'
    data.sensor_fit = 'HORIZONTAL'
    data.ortho_scale = width
    data.clip_end = 500
    cam = bpy.data.objects.new('cam', data)
    cam.matrix_world = matrix
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return cam


def render_array(width, height):
    """Renders to linear float RGBA, premultiplied, top row first."""
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 0
    scene.cycles.transparent_max_bounces = 128
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '16'
    path = os.path.join(CACHE, f'_pass_{os.getpid()}.exr')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = 'Non-Color'
    out = np.empty(width * height * 4, 'f4')
    img.pixels.foreach_get(out)
    bpy.data.images.remove(img)
    os.remove(path)
    return out.reshape(height, width, 4)[::-1].copy()
