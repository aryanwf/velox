"""Downloads the CC0 sources and packs the city surface textures into src/world/assets/.

    python scripts/city/pack-textures.py [--cache DIR] [--sheet FILE]

Needs Python 3.12 with numpy, scipy and Pillow. Raw downloads go to the cache (default: the
system temp folder) and are never committed. The output has no randomness beyond fixed seeds.

<name>_albedo.webp  sRGB, mild AO multiplied in
<name>_orm.webp     R = normal X, G = normal Y (OpenGL, +Y up the image), B = roughness
"""
import argparse
import datetime
import io
import json
import tempfile
import urllib.request
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

OUT = Path(__file__).resolve().parents[2] / 'src' / 'world' / 'assets'

# Layer order is a contract with the shaders. flatten: how much large-scale brightness variation
# is removed. contrast: exponent on luminance. sat: saturation kept. lum: target mean, None = natural.
WALLS = [
    dict(name='wall0_concrete', asset='concrete_wall_006', flatten=0.6, contrast=0.8, sat=0.45),
    dict(name='wall1_brick', asset='brick_wall_006', flatten=0.6, contrast=0.8, sat=0.8),
    dict(name='wall2_plaster', asset='plastered_wall_03', flatten=0.5, contrast=1.1, sat=0.45, streaks=0.45),
    dict(name='wall3_stone', asset='large_grey_tiles', flatten=0.7, contrast=0.75, sat=0.4),
    dict(name='wall4_painted_metal', asset='rusty_metal_sheet', flatten=0.6, contrast=0.9, sat=0.55),
    dict(name='wall5_rust', asset='rust_coarse_01', flatten=1.0, contrast=1.2, sat=0.85, blur=30),
    dict(name='wall6_corrugated', asset='worn_corrugated_iron', flatten=0.6, contrast=0.8, sat=0.35),
    dict(name='wall7_panels', asset='concrete_wall_004', flatten=0.6, contrast=1.0, sat=0.4),
]
PAVEMENT = dict(name='pavement', asset='concrete_pavement', flatten=0.6, contrast=1.0, sat=0.6, lum=None)
ASPHALT = 'Asphalt026C'
MANHOLE = 'ManholeCover005'

cache = Path()
sources: list[dict] = []


def fetch(url: str, filename: str) -> bytes:
    path = cache / filename
    if not path.exists():
        request = urllib.request.Request(url, headers={'User-Agent': 'neon-street-racer-pack/1.0'})
        with urllib.request.urlopen(request, timeout=240) as response:
            path.write_bytes(response.read())
    return path.read_bytes()


def image(data: bytes, mode: str) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(data)).convert(mode), np.float32) / 255


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def luminance(c: np.ndarray) -> np.ndarray:
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def shrink(a: np.ndarray, size: int) -> np.ndarray:
    """Box filter: exact at the borders, so the tile stays seamless."""
    k = a.shape[0] // size
    assert a.shape[0] == a.shape[1] == size * k, a.shape
    return a.reshape(size, k, size, k, -1).mean((1, 3)).squeeze()


def polyhaven(asset: str) -> dict:
    files = json.loads(fetch(f'https://api.polyhaven.com/files/{asset}', f'{asset}.files.json'))
    info = json.loads(fetch(f'https://api.polyhaven.com/info/{asset}', f'{asset}.info.json'))
    maps, urls = {}, []
    for key, wanted, mode in (('albedo', ('diffuse', 'diff', 'col'), 'RGB'), ('normal', ('nor_gl',), 'RGB'),
                              ('rough', ('rough',), 'L'), ('ao', ('ao',), 'L')):
        found = next((k for w in wanted for k in files if k.lower().startswith(w)), None)
        if found is None:
            print(f'  {asset}: no {key} map')
            continue
        url = files[found]['2k']['jpg']['url']
        urls.append(url)
        maps[key] = image(fetch(url, url.rsplit('/', 1)[1]), mode)
    sources.append(dict(name=f"{info['name']} (`{asset}`)", page=f'https://polyhaven.com/a/{asset}', urls=urls,
                        author=', '.join(info['authors']), size=info['dimensions'][0] / 1000))
    return maps


def ambientcg(asset: str, variant: str) -> dict:
    url = f'https://ambientcg.com/get?file={asset}_{variant}.zip'
    archive = zipfile.ZipFile(io.BytesIO(fetch(url, f'{asset}_{variant}.zip')))
    maps = {}
    for key, suffix, mode in (('albedo', '_Color.', 'RGB'), ('normal', '_NormalGL.', 'RGB'),
                              ('rough', '_Roughness.', 'L'), ('ao', '_AmbientOcclusion.', 'L'),
                              ('opacity', '_Opacity.', 'L')):
        found = next((n for n in archive.namelist() if suffix in n), None)
        if found:
            maps[key] = image(archive.read(found), mode)
    sources.append(dict(name=asset, page=f'https://ambientcg.com/a/{asset}', urls=[url],
                        author='Lennart Demes (ambientCG)', size=None))
    return maps


def noise(size: int, fx: int, fy: int, seed: int, octaves: int = 4) -> np.ndarray:
    """Tileable value noise in 0..1 with fx by fy cells in the first octave."""
    rng = np.random.default_rng(seed)
    total, weight = np.zeros((size, size), np.float32), 0.0
    axis = (np.arange(size) + 0.5) / size
    for o in range(octaves):
        cx, cy = min(fx << o, size), min(fy << o, size)
        yy, xx = np.meshgrid(axis * cy, axis * cx, indexing='ij')
        total += map_coordinates(rng.random((cy, cx)), [yy, xx], order=3, mode='grid-wrap') * 0.5 ** o
        weight += 0.5 ** o
    total /= weight
    low, high = np.percentile(total, [1, 99])
    return np.clip((total - low) / (high - low), 0, 1)


def smooth(a, low, high):
    t = np.clip((a - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def fit_gamut(rgb: np.ndarray) -> np.ndarray:
    """Pulls colours above the ceiling towards grey at the same luminance instead of clipping hue."""
    lum = np.minimum(luminance(rgb), 0.92)[..., None]
    peak = rgb.max(-1, keepdims=True)
    t = np.clip((0.96 - lum) / np.maximum(peak - lum, 1e-5), 0, 1)
    return np.clip(lum + (rgb - lum) * t, 0, 1)


def grade(rgb: np.ndarray, spec: dict) -> np.ndarray:
    lum = np.maximum(luminance(rgb), 1e-4)
    mean = lum.mean()
    low = gaussian_filter(lum, rgb.shape[0] / spec.get('blur', 12), mode='wrap')
    new = lum * (mean / low) ** spec['flatten']
    new = mean * (new / mean) ** spec['contrast']
    rgb = rgb * (new / lum)[..., None]
    rgb = new[..., None] + (rgb - new[..., None]) * spec['sat']
    target = spec.get('lum', 0.5) or mean
    gain = target / mean
    sample = rgb[::4, ::4]
    for _ in range(12):
        gain *= target / luminance(fit_gamut(sample * gain)).mean()
    return fit_gamut(rgb * gain)


def pack_normal(normal: np.ndarray, size: int) -> np.ndarray:
    n = shrink(normal * 2 - 1, size)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-5)
    return n[..., :2] * 0.5 + 0.5


def save(name: str, data: np.ndarray, **options) -> None:
    path = OUT / f'{name}.webp'
    Image.fromarray((np.clip(data, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, method=4, **options)
    print(f'  {path.name}: {path.stat().st_size / 1024:.0f} KiB')


def save_set(name: str, albedo: np.ndarray, orm: np.ndarray) -> None:
    save(f'{name}_albedo', to_srgb(albedo), quality=85)
    # Lossy WebP halves the colour resolution, which smears normal X and roughness (RMS error
    # about 10 of 255). Lossless with coarser steps is far closer. A flat normal stays at 128.
    step = np.array([3, 3, 4])
    save(f'{name}_orm', (np.round((orm * 255 - 128) / step) * step + 128) / 255, lossless=True, quality=75)
    back = image((OUT / f'{name}_orm.webp').read_bytes(), 'RGB')
    error = np.sqrt(((back - orm) ** 2).mean((0, 1))) * 255
    print(f'  {name}: mean linear luminance {luminance(albedo).mean():.3f}, mean linear RGB '
          f'{albedo.mean((0, 1)).round(3)}, roughness {orm[..., 2].mean():.2f}, '
          f'packed RMS error {error.round(1)} of 255')


def material(spec: dict, size: int) -> None:
    maps = polyhaven(spec['asset'])
    albedo = shrink(to_linear(maps['albedo']), size)
    if 'ao' in maps:
        albedo = albedo * (1 - 0.6 * (1 - shrink(maps['ao'], size)))[..., None]
    rough = shrink(maps['rough'], size)
    if spec.get('streaks'):
        # Rain streaks: narrow across, long down the wall, only below irregular patches.
        fine = smooth(noise(size, 48, 2, 21, 3), 0.5, 1.0)
        broad = smooth(noise(size, 14, 1, 22, 3), 0.45, 0.95)
        dirt = np.clip(fine * 0.6 + broad * 0.7, 0, 1) * (0.35 + 0.65 * noise(size, 3, 3, 23))
        albedo = albedo * (1 - spec['streaks'] * dirt)[..., None]
        rough = np.clip(rough + 0.08 * dirt, 0, 1)
    save_set(spec['name'], grade(albedo, spec), np.dstack([pack_normal(maps['normal'], size), rough]))


def asphalt() -> None:
    # The detail map is 1024: at 2048 it is either 5 MB lossless or loses its grain to lossy WebP.
    maps = ambientcg(ASPHALT, '2K-JPG')
    albedo = to_linear(maps['albedo'])
    if 'ao' in maps:
        albedo = albedo * (1 - 0.6 * (1 - maps['ao']))[..., None]
    spec = dict(flatten=0.6, contrast=1.0, sat=0.6, lum=None)
    save_set('asphalt', grade(albedo, spec), np.dstack([pack_normal(maps['normal'], 1024), shrink(maps['rough'], 1024)]))


def manhole() -> None:
    """Resamples the photographed cover so that its rim is a circle of radius 0.49 around (0.5, 0.5)."""
    size = 512
    maps = ambientcg(MANHOLE, '2K-JPG')
    solid = maps['opacity'] > 0.5
    ys, xs = np.nonzero(solid)
    h, w = solid.shape
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    # The cut-out has a ragged edge, so take the radius that almost every direction reaches.
    angle, distance = np.arctan2(ys - cy, xs - cx), np.hypot(ys - cy, xs - cx)
    bins = ((angle + np.pi) / (2 * np.pi) * 180).astype(int) % 180
    rim = np.array([distance[bins == b].max() for b in range(180)])
    radius = np.percentile(rim, 5) * 0.985
    print(f'  manhole: image {w}x{h}, centre {cx:.0f},{cy:.0f}, radius {radius:.0f}, rim {rim.min():.0f}..{rim.max():.0f}')
    k = 3
    axis = ((np.arange(size * k) + 0.5) / (size * k) - 0.5) / 0.49 * radius
    yy, xx = np.meshgrid(axis, axis, indexing='ij')
    # Outside the rim, repeat the rim itself: mipmaps then never pull in background colour.
    pull = np.minimum(1, radius * 0.995 / np.maximum(np.hypot(xx, yy), 1e-3))
    coords = [yy * pull + cy, xx * pull + cx]

    # The casting carries a maker's name, standards marks and a logo. Overwrite them with clean parts
    # of the same cover. Lengths are in 1/490 of the radius, angles in degrees clockwise from the right.
    unit = radius / 490
    r = np.hypot(xx, yy) / unit
    theta = np.degrees(np.arctan2(yy, xx))
    turn = np.zeros_like(r)
    weight = np.zeros_like(r)
    for start, end, angle in ((-61, -31, 90), (31, 61, 180), (113, 153, 270), (7, 20, 180)):
        inside = smooth(np.minimum(theta - start, end - theta), 0, 1) * smooth(r, 379, 383)
        turn = np.where(inside > 0, np.radians(angle), turn)
        weight = np.maximum(weight, inside)
    cos, sin = np.cos(turn), np.sin(turn)
    hub = 1 - smooth(r, 68, 74)
    clean_x = np.where(hub > 0, xx + 152 * unit, (xx * cos + yy * sin) * pull)
    clean_y = np.where(hub > 0, yy + 152 * unit, (yy * cos - xx * sin) * pull)
    clean = [clean_y + cy, clean_x + cx]
    weight = np.maximum(weight, hub)[..., None]

    def take(a, is_normal=False):
        a = a[..., None] if a.ndim == 2 else a
        base, patch = (np.dstack([map_coordinates(a[..., c], at, order=1, mode='nearest') for c in range(a.shape[2])])
                       for at in (coords, clean))
        if is_normal:  # turn the vectors with the pixels; Y points up, so clockwise is negative
            nx, ny = patch[..., 0] - 0.5, patch[..., 1] - 0.5
            patch = np.dstack([nx * cos + ny * sin + 0.5, ny * cos - nx * sin + 0.5, patch[..., 2]])
        return base * (1 - weight) + patch * weight

    albedo = shrink(take(to_linear(maps['albedo'])), size)
    if 'ao' in maps:
        albedo = albedo * (1 - 0.6 * (1 - shrink(take(maps['ao']), size)))[..., None]
    lum = luminance(albedo)[..., None]
    albedo = lum + (albedo - lum) * 0.6
    save_set('manhole', albedo, np.dstack([pack_normal(take(maps['normal'], True), size), shrink(take(maps['rough']), size)]))


def road_mask() -> None:
    """16 m x 16 m at 64 px/m. Column 0 is x = 0, the middle lane; lanes repeat every 4 m."""
    size, s = 1024, 2048
    m = s / 16
    rng = np.random.default_rng(7)

    def layer(paint) -> np.ndarray:
        canvas = Image.new('L', (s, s))
        paint(ImageDraw.Draw(canvas))
        return np.asarray(canvas, np.float32) / 255

    def wrapped(draw, points, width, value):
        for ox in (-s, 0, s):
            for oy in (-s, 0, s):
                draw.line([(x + ox, y + oy) for x, y in points], fill=value, width=width, joint='curve')

    def crack(draw, x, y, heading, length, width, depth=0):
        points, turn, step = [(x, y)], heading, 0.07 * m
        for i in range(int(length * m / step)):
            turn = heading + (turn - heading) * 0.8 + rng.normal(0, 0.42)
            x, y = x + np.cos(turn) * step, y + np.sin(turn) * step
            points.append((x, y))
            if depth < 2 and rng.random() < 0.022:
                crack(draw, x, y, turn + rng.choice([-1, 1]) * rng.uniform(0.5, 1.2), length * rng.uniform(0.15, 0.4),
                      max(width - 1, 1), depth + 1)
        cut = max(2, len(points) * 2 // 3)
        wrapped(draw, points[:cut + 1], width, 255)
        wrapped(draw, points[cut:], max(width - 1, 1), 200)

    def cracks(draw):
        for _ in range(8):
            crack(draw, rng.uniform(0, s), rng.uniform(0, s), rng.choice([-1, 1]) * np.pi / 2 + rng.normal(0, 0.3),
                  rng.uniform(3, 8), int(rng.integers(3, 5)))
        for _ in range(7):
            crack(draw, rng.uniform(0, s), rng.uniform(0, s), rng.choice([0, np.pi]) + rng.normal(0, 0.45),
                  rng.uniform(1.5, 4), int(rng.integers(2, 4)))

    long_cracks = layer(cracks)
    # A few areas of fine crazing: cell borders of a jittered Voronoi pattern.
    seeds = rng.random((1500, 2))
    axis = (np.arange(s) + 0.5) / s
    yy, xx = np.meshgrid(axis, axis, indexing='ij')
    warp = [(noise(s, 40, 40, 31 + i, 3) - 0.5) * 0.012 for i in range(2)]
    near = cKDTree(seeds, boxsize=1).query(np.stack([(yy + warp[0]) % 1, (xx + warp[1]) % 1], -1).reshape(-1, 2),
                                           k=2, workers=-1)[0]
    border = (near[:, 1] - near[:, 0]).reshape(s, s) * 16
    crazing = (1 - smooth(border, 0.008, 0.035)) * smooth(noise(s, 5, 5, 33), 0.72, 0.9) * 0.7
    red = np.maximum(gaussian_filter(long_cracks, 0.6, mode='wrap'), crazing)
    red *= 0.65 + 0.35 * noise(s, 60, 60, 34, 2)

    patches = [  # centre x, centre y, width, length in metres, strength
        (4.3, 3.0, 2.4, 3.6, 0.55), (11.6, 9.4, 2.0, 5.0, 0.45), (0.3, 12.2, 2.8, 2.2, 0.5),
        (7.6, 13.4, 1.2, 1.6, 0.6), (14.6, 5.2, 1.4, 1.1, 0.4), (3.2, 8.6, 0.9, 2.6, 0.4),
    ]
    green = np.zeros((s, s), np.float32)
    wobble = [(noise(s, 24, 24, 41 + i, 3) - 0.5) * 0.07 for i in range(2)]
    metres = [axis * 16, axis * 16]
    my, mx = np.meshgrid(*metres, indexing='ij')
    mx, my = mx + wobble[0], my + wobble[1]
    tar = 0.6 + 0.4 * noise(s, 30, 30, 43, 3)
    for x, y, width, length, strength in patches:
        dx = np.abs((mx - x + 8) % 16 - 8) - width / 2
        dy = np.abs((my - y + 8) % 16 - 8) - length / 2
        edge = np.maximum(dx, dy)
        green = np.maximum(green, strength * (1 - smooth(edge, -0.02, 0.02)))
        green = np.maximum(green, (1 - smooth(np.abs(edge), 0.02, 0.05)) * tar)

    def seams(draw):
        for x, start, length in ((2.05, 1, 9), (6.0, 7, 11), (9.95, 0, 6.5), (14.0, 5, 10)):
            ys = np.arange(start, start + length, 0.1)
            xs = x + np.cumsum(rng.normal(0, 0.008, len(ys)))
            wrapped(draw, list(zip(xs * m, ys * m)), 7, 255)
        for y, start, length in ((6.4, 6.2, 5.6), (15.0, 9.5, 8.3)):
            xs = np.arange(start, start + length, 0.1)
            ys = y + np.cumsum(rng.normal(0, 0.01, len(xs)))
            wrapped(draw, list(zip(xs * m, ys * m)), 7, 255)

    green = np.maximum(green, gaussian_filter(layer(seams), 1, mode='wrap') * tar)

    flakes = smooth(noise(s, 90, 90, 51, 4), 0.5, 0.72)
    areas = noise(s, 7, 5, 52, 4)
    scratches = smooth(noise(s, 220, 5, 53, 2), 0.62, 0.95)
    blue = np.clip(flakes * smooth(areas, 0.15, 0.8) + 0.6 * scratches * areas + 0.35 * smooth(areas, 0.6, 1), 0, 1)

    lane = (axis * 16 + 2) % 4 - 2  # distance from the lane centre
    tyres = np.exp(-((np.abs(lane) - 0.85) / 0.27) ** 2)
    drip = np.exp(-(lane / 0.33) ** 2)
    alpha = tyres * (0.25 + 0.4 * noise(s, 8, 2, 61)) + drip * (0.1 + 0.5 * smooth(noise(s, 12, 5, 62), 0.3, 1))
    for _ in range(46):
        x, y, r = rng.integers(0, 4) * 4 + rng.normal(0, 0.5), rng.uniform(0, 16), rng.uniform(0.04, 0.26)
        d = np.hypot((mx - x + 8) % 16 - 8, (my - y + 8) % 16 - 8)
        alpha = np.maximum(alpha, (1 - smooth(d, r * 0.35, r)) * rng.uniform(0.5, 0.95))
    alpha += 0.12 * noise(s, 5, 5, 63)

    rgb = shrink(np.dstack([red, green, blue]), size)
    # Fewer levels cost nothing visible in a mask and halve the lossless file.
    save('road_mask', np.round(rgb * 31) / 31, lossless=True, quality=100)
    grey = shrink(alpha, size)
    save('road_oil', np.dstack([grey] * 3), quality=90)
    print(f'  road mask means: cracks {red.mean():.3f}, tar {green.mean():.3f}, wear {blue.mean():.3f}, oil {alpha.mean():.3f}')


def licences() -> None:
    today = datetime.date.today().isoformat()
    lines = ['# Texture sources', '',
             'Everything here is CC0 1.0 (public domain, <https://creativecommons.org/publicdomain/zero/1.0/>).',
             'Licence pages: <https://polyhaven.com/license>, <https://docs.ambientcg.com/license/>.',
             'The files were resized, graded and repacked by `scripts/city/pack-textures.py`, which also writes this list.', '']
    for used, source in sources:
        lines += [f"## {source['name']}", '', f'- Used in: `{used}_albedo.webp`, `{used}_orm.webp`',
                  f"- Page: <{source['page']}>", *[f'- Download: <{u}>' for u in source['urls']],
                  f"- Author: {source['author']}", '- Licence: CC0 1.0', f'- Downloaded: {today}', '']
    lines += ['## Road mask', '', '- Files: `road_mask.webp`, `road_oil.webp`',
              '- Generated by `scripts/city/pack-textures.py` for this project; no outside source.', '']
    (OUT / 'LICENSES.md').write_text('\n'.join(lines), encoding='utf-8', newline='\n')


def contact_sheet(path: str) -> None:
    """Per set: albedo tiled 2x2, then the packed map."""
    names = [w['name'] for w in WALLS] + ['asphalt', 'pavement', 'manhole']
    cell = 400
    sheet = Image.new('RGB', (6 * cell, 4 * cell))
    draw = ImageDraw.Draw(sheet)
    tiles = [(n, OUT / f'{n}_albedo.webp', 2 if n != 'manhole' else 1) for n in names]
    tiles += [(f'{n} orm', OUT / f'{n}_orm.webp', 1) for n in names]
    tiles += [('road_mask', OUT / 'road_mask.webp', 1), ('road_oil', OUT / 'road_oil.webp', 1)]
    for i, (label, file, n) in enumerate(tiles):
        small = Image.open(file).convert('RGB').resize((cell // n, cell // n), Image.LANCZOS)
        x, y = i % 6 * cell, i // 6 * cell
        for a in range(n):
            for b in range(n):
                sheet.paste(small, (x + a * cell // n, y + b * cell // n))
        draw.rectangle((x, y, x + 130, y + 12), fill='black')
        draw.text((x + 2, y), label, fill='white')
    sheet.save(path)


JOBS = {
    **{w['name']: lambda w=w: material(w, 1024) for w in WALLS},
    'asphalt': asphalt,
    'pavement': lambda: material(PAVEMENT, 1024),
    'manhole': manhole,
    'road': road_mask,
}


def run(name: str, cache_dir: Path) -> list[tuple[str, dict]]:
    global cache
    cache = cache_dir
    sources.clear()
    JOBS[name]()
    return [(name, s) for s in sources]


def main() -> None:
    global sources
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', default=str(Path(tempfile.gettempdir()) / 'nsr-tex'))
    parser.add_argument('--sheet', help='also write a contact sheet to this file')
    parser.add_argument('--only', help='rebuild only the sets whose name contains this; leaves LICENSES.md alone')
    args = parser.parse_args()
    cache_dir = Path(args.cache)
    cache_dir.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    names = [n for n in JOBS if not args.only or args.only in n]
    with ProcessPoolExecutor(min(2, len(names))) as pool:
        sources = [s for group in pool.map(run, names, [cache_dir] * len(names)) for s in group]
    if not args.only:
        licences()
    total = sum(f.stat().st_size for f in OUT.glob('*.webp'))
    print(f'total {total / 1e6:.2f} MB')
    if args.sheet:
        contact_sheet(args.sheet)


if __name__ == '__main__':
    main()
