"""
Rebuilds the snow map's models and textures. Needs Blender 5.3, an NVIDIA card, and Python with numpy and Pillow.

  python tools/blender/snow/build.py [step ...]      no step: all of them, in this order

  atlas       branches_*.webp
  tiers       only the two images for LOD2; part of atlas
  trees       trees.glb
  impostors   impostors_*.webp (reads trees.glb and the atlas)
  boulders    boulders.glb
  roadside    roadside.glb
  spectators  spectators.glb
  meta        meta.ts in both folders, from the finished files; no Blender

Trees, atlas and impostors go to src/world/shared/conifers/, the rest to src/world/snow/assets/.
  preview     images in shots/blender/, git-ignored
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER = os.environ.get('BLENDER', r'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe')
NOISE = ('Fra:', 'Saved:', 'Time:', 'Blender quit', 'Blender 5')


def blender(script, *args):
    command = [BLENDER, '--background', '--factory-startup', '--python-exit-code', '1', '--python', os.path.join(HERE, script), '--', *args]
    run = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    for line in run.stdout:
        if line.strip() and not line.startswith(NOISE) and '| Saved' not in line:
            print(line.rstrip(), flush=True)
    if run.wait():
        raise SystemExit(f'{script} failed')


def python(script, *args):
    subprocess.run([sys.executable, os.path.join(HERE, script), *args], check=True)


STEPS = {
    'atlas': lambda: (blender('atlas.py'), python('pack.py', 'atlas'), blender('tiers.py'), python('pack.py', 'atlas')),
    'tiers': lambda: (blender('tiers.py'), python('pack.py', 'atlas')),
    'trees': lambda: python('trees.py'),
    'impostors': lambda: (blender('impostors.py'), python('pack.py', 'impostors')),
    'boulders': lambda: python('boulders.py'),
    'roadside': lambda: python('roadside.py'),
    'spectators': lambda: python('spectators.py'),
    'meta': lambda: python('meta.py'),
    'preview': lambda: blender('preview.py'),
}

if __name__ == '__main__':
    for step in sys.argv[1:] or [k for k in STEPS if k != 'tiers']:
        print(f'== {step}', flush=True)
        STEPS[step]()
