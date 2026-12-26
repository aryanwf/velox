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

ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))


def corners(x, z, y):
    return [(sx * x, sy * y, z) for sx in (-1, 1) for sy in (-1, 1)]


# Same numbers as TRAFFIC_SPECS in src/core/vehicleSpecs.ts.
SPECS = {
    'coupe': dict(length=4.6, width=1.9, height=1.45, hover=0.3, pods=corners(0.75, 0.36, 1.6)),
    'van': dict(length=5.4, width=2.05, height=2.6, hover=0.35, pods=corners(0.8, 0.4, 1.9)),
    'truck': dict(length=8.5, width=2.5, height=3.6, hover=0.4, pods=corners(1, 0.45, 3.2)),
    'sedan': dict(length=4.9, width=1.95, height=1.65, hover=0.3, pods=corners(0.76, 0.36, 1.7)),
    'suv': dict(length=4.8, width=2.0, height=1.95, hover=0.35, pods=corners(0.78, 0.4, 1.6)),
    'bus': dict(length=11, width=2.55, height=3.5, hover=0.4, pods=corners(1, 0.45, 4)),
}
LOD1_TRIANGLES = 4300
LOD2_TRIANGLES, LOD2_LAMPS = 540, 130


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    option = lambda name, default: args[args.index(name) + 1] if name in args else default
    export, clay = '--export' in args, '--clay' in args
    views = [w for w in option('--views', '').split(',') if w]
    lods = [int(n) for n in option('--lods', '0,1,2' if export else '0').split(',')]
    paint = int(option('--paint', '2f4a60'), 16)
    names = [a for a in args if a in SPECS or a == 'flyers'] or [*SPECS, 'flyers']
    close = float(option('--close', '1'))
    for name in names:
        kit.reset()
        module = importlib.import_module(name)
        if name == 'flyers':
            meshes = module.build()
        else:
            meshes = {}
            for lod in lods:
                start = time.time()
                spec = dict(SPECS[name], name=name)
                vehicle = module.build(spec, lod)
                objects = vehicle.objects()
                if lod == 1:
                    rest, lamps = kit.split_lights(objects)
                    objects = [kit.decimate([rest], LOD1_TRIANGLES), lamps]
                if lod == 2:
                    rest, lamps = kit.split_lights(objects)
                    objects = [kit.decimate([rest], LOD2_TRIANGLES), kit.decimate([lamps], LOD2_LAMPS)]
                meshes[f'{name}_{lod}'] = kit.finish(objects, (56 if export else 20) if lod < 2 else 24)
                if vehicle.glass:
                    meshes[f'{name}_{lod}_glass'] = kit.finish(vehicle.glass, 0)
                m = meshes[f'{name}_{lod}']
                if '--count' in args:
                    ids, n = np.unique(m['mat'][m['index'][::3]], return_counts=True)
                    print('  ', ', '.join(f'{list(kit.PALETTE)[i]} {c}' for c, i in sorted(zip(n.tolist(), ids.tolist()), reverse=True)[:9]))
                size = f"{(m['pos'].min(0)).round(2)} {(m['pos'].max(0)).round(2)}"
                print(f'== {name} lod{lod}: {len(m["index"]) // 3} tris, {len(m["pos"])} verts, {time.time() - start:.1f} s, {size}', flush=True)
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
            for group, obs in groups.items():
                for other in groups.values():
                    for ob in other:
                        ob.hide_render = other is not obs
                extent = (SPECS[name]['length'], SPECS[name]['width'], SPECS[name]['height']) if name in SPECS else (4.5, 2.4, 1.6)
                for view in views:
                    output.render(os.path.join(folder, f'{group}-{view}{"-clay" if clay else ""}.png'), extent, view, close)
                    print(f'== rendered {group}-{view}', flush=True)
            del bpy


main()
