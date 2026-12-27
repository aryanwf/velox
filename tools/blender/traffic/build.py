"""
Builds the traffic GLBs, and previews to look at.

  blender --background --factory-startup --python tools/blender/traffic/build.py -- [names] [--export] [--views rear34,side] [--lods 0,1,2] [--paint 7c1f1c] [--clay]

--export writes src/vehicles/assets/traffic/<name>.glb. Previews go to shots/blender/ (git-ignored).
"""
import importlib
import os
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True



def full_speed():
    """Windows runs hidden processes on battery in efficiency mode, which made builds about 15 times slower."""
    if sys.platform != 'win32':
        return
    import ctypes
    state = (ctypes.c_ulong * 3)(1, 1, 0)
    kernel = ctypes.WinDLL('kernel32')
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.SetProcessInformation(ctypes.c_void_p(kernel.GetCurrentProcess()), 4, ctypes.byref(state), 12)


full_speed()

import kit  # noqa: E402
import output  # noqa: E402
import wheels as wheels_module  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))


# Sizes, axles and tyres as in TRAFFIC_SPECS, src/core/vehicleSpecs.ts; y is forward here, so it is -z there.
# model: floor and roof height in which the body is drawn (see common.Vehicle).
SPECS = {
    'coupe': dict(length=4.6, width=1.9, height=1.32, clearance=0.13, model=(0.30, 1.45), axles=((1.4, 1.62, 0.34, 0.245, 'coupe'), (-1.35, 1.60, 0.34, 0.265, 'coupe'))),
    'van': dict(length=5.4, width=2.05, height=2.45, clearance=0.19, model=(0.35, 2.60), axles=((1.8, 1.74, 0.355, 0.225, 'van'), (-1.6, 1.72, 0.355, 0.225, 'van'))),
    'truck': dict(length=8.5, width=2.5, height=3.5, clearance=0.30, model=(0.40, 3.60), axles=((3.05, 2.10, 0.48, 0.28, 'heavy'), (-1.95, 1.86, 0.48, 0.58, 'dual'))),
    'sedan': dict(length=4.9, width=1.95, height=1.48, clearance=0.15, model=(0.30, 1.65), axles=((1.5, 1.64, 0.34, 0.235, 'sedan'), (-1.4, 1.64, 0.34, 0.235, 'sedan'))),
    'suv': dict(length=4.8, width=2.0, height=1.75, clearance=0.20, model=(0.35, 1.95), axles=((1.44, 1.68, 0.375, 0.255, 'suv'), (-1.4, 1.68, 0.375, 0.255, 'suv'))),
    'bus': dict(length=11, width=2.55, height=3.2, clearance=0.27, model=(0.40, 3.50), axles=((2.95, 2.14, 0.49, 0.29, 'heavy'), (-2.85, 1.88, 0.49, 0.60, 'dual'))),
    # Height to the top of the light bar; the roof is at 1.40.
    'police': dict(length=5.1, width=2.0, height=1.55, clearance=0.15, model=(0.30, 1.70), axles=((1.55, 1.70, 0.35, 0.255, 'coupe'), (-1.5, 1.70, 0.35, 0.255, 'coupe'))),
    # Drawn as one: the lorry is the tractor at the front end of its 16 m, the trailer hangs on the pivot below.
    # Both have their origin at the kingpin, 3.15 m ahead of the middle of the lorry.
    'lorry': dict(origin=3.15, length=16, width=2.55, height=4.0, clearance=0.28, model=(0.28, 4.0), axles=((6.55, 2.08, 0.50, 0.31, 'heavy'), (2.85, 1.86, 0.50, 0.58, 'dual'))),
    'coach': dict(length=12, width=2.55, height=3.7, clearance=0.30, model=(0.30, 3.7), axles=((3.30, 2.10, 0.50, 0.30, 'heavy'), (-2.90, 1.86, 0.50, 0.58, 'dual'))),
    'pickup': dict(length=5.4, width=1.98, height=1.85, clearance=0.23, model=(0.23, 1.85), axles=((1.75, 1.68, 0.39, 0.265, 'suv'), (-1.65, 1.68, 0.39, 0.265, 'suv'))),
    # Not in TRAFFIC_SPECS. Origin on the road under the kingpin; it reaches 1.35 m ahead and 11.15 m back.
    'trailer': dict(length=22.3, width=2.55, height=4.0, clearance=0.28, model=(0.28, 4.0),
                    axles=tuple((y, 2.06, 0.50, 0.385, 'heavy') for y in (-6.6, -7.9, -9.2))),
}
# Near model with its four wheels.
NEAR_TRIANGLES = 15000
LOD1_TRIANGLES = 3700
LOD2_TRIANGLES, LOD2_LAMPS = 420, 110


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    option = lambda name, default: args[args.index(name) + 1] if name in args else default
    export, clay = '--export' in args, '--clay' in args
    views = [w for w in option('--views', '').split(',') if w]
    lods = [int(n) for n in option('--lods', '0,1,2' if export else '0').split(',')]
    paint = int(option('--paint', '2f4a60'), 16)
    names = [a for a in args if a in SPECS or a == 'wheels'] or [*SPECS, 'wheels']
    close = float(option('--close', '1'))
    for name in names:
        kit.reset()
        module = importlib.import_module(name)
        if name == 'wheels':
            meshes = module.build()
        else:
            meshes = {}
            wheel_triangles = sum(2 * kit.triangles(wheels_module.design(axle[4])) for axle in SPECS[name]['axles'])
            for lod in lods:
                start = time.time()
                spec = dict(SPECS[name], name=name, budget=NEAR_TRIANGLES - wheel_triangles)
                vehicle = module.build(spec, lod)
                objects, wheels = vehicle.objects()
                if lod == 1:
                    rest, lamps, heads = kit.split_lights(objects)
                    objects = [ob for ob in (kit.decimate([rest], LOD1_TRIANGLES), lamps, heads, *wheels) if ob]
                if lod == 2:
                    rest, lamps, heads = kit.split_lights(objects)
                    objects = [ob for ob in (kit.decimate([rest], LOD2_TRIANGLES), kit.decimate([lamps], LOD2_LAMPS), heads, *wheels) if ob]
                meshes[f'{name}_{lod}'] = kit.finish(objects)
                if vehicle.glass:
                    meshes[f'{name}_{lod}_glass'] = kit.finish(vehicle.glass, bake=False)
                m = meshes[f'{name}_{lod}']
                if '--count' in args:
                    ids, n = np.unique(m['mat'][m['index'][::3]], return_counts=True)
                    print('  ', ', '.join(f'{list(kit.PALETTE)[i]} {c}' for c, i in sorted(zip(n.tolist(), ids.tolist()), reverse=True)[:9]))
                size = f"{(m['pos'].min(0)).round(2)} {(m['pos'].max(0)).round(2)}"
                print(f'== {name} lod{lod}: {len(m["index"]) // 3} tris, {len(m["pos"])} verts, {time.time() - start:.1f} s, {size}', flush=True)
        if name in SPECS and f'{name}_0' in meshes:
            total = wheel_triangles + sum(len(meshes[k]['index']) // 3 for k in (f'{name}_0', f'{name}_0_glass') if k in meshes)
            print(f'== {name} near total: {total} tris with {wheel_triangles} in wheels (goal {NEAR_TRIANGLES})', flush=True)
        for key, m in meshes.items():
            if key.endswith('_glass'):
                print(f'== {key}: {len(m["index"]) // 3} tris', flush=True)
        if export:
            folder = os.path.join(ROOT, 'src', 'vehicles', 'assets', 'traffic')
            os.makedirs(folder, exist_ok=True)
            path = os.path.join(folder, f'{name}.glb')
            output.write_glb(path, meshes)
            print(f'== wrote {path}: {os.path.getsize(path) / 1024:.0f} KB', flush=True)
        if views:
            output.setup_scene()
            folder = os.path.join(ROOT, 'shots', 'blender')
            os.makedirs(folder, exist_ok=True)
            groups = {}
            for key, m in meshes.items():
                ob = output.preview_object(m, paint, key.endswith('_glass'), clay)
                groups.setdefault(key.removesuffix('_glass'), []).append(ob)
            import bpy
            if name in SPECS and '0' in option('--lods', '0'):
                for y, track, r, w, design in SPECS[name]['axles']:
                    m = kit.finish(wheels_module.design(design), bake=False)
                    size = wheels_module.DESIGNS[design]
                    for side in (-1, 1):
                        ob = output.preview_object(m, paint, False, clay)
                        ob.location, ob.scale = (side * track / 2, y - SPECS[name].get('origin', 0), r), (w / size[1], r / size[0], r / size[0])
                        ob.rotation_euler = (0.3, 0, 0 if side > 0 else 3.14159)
                        groups[f'{name}_0'].append(ob)
            for group, obs in groups.items():
                for other in groups.values():
                    for ob in other:
                        ob.hide_render = other is not obs
                extent = (SPECS[name]['length'], SPECS[name]['width'], SPECS[name]['height']) if name in SPECS else (0.9, 0.6, 0.0)
                for view in views:
                    output.render(os.path.join(folder, f'{group}-{view}{"-clay" if clay else ""}.png'), extent, view, close)
                    print(f'== rendered {group}-{view}', flush=True)
            del bpy


main()
