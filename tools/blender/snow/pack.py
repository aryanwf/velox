"""
Plain Python (numpy, Pillow): makes the bark, bleeds colour past the alpha edge and writes the WebP files.
  python pack.py atlas | impostors
"""
import os
import sys

import numpy as np
from PIL import Image

from layout import BARK, CELLS, SIZE, asset

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '../../../shots/blender/cache')
SHOTS = os.path.dirname(CACHE)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c < 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def lin(r, g, b):
    c = np.array([r, g, b], 'f4') / 255
    return np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def bleed(colour, weight):
    """Fills everything outside the silhouette from ever coarser averages, so that no mipmap picks up a foreign colour."""
    levels = [(colour * weight[..., None], weight)]
    while min(levels[-1][1].shape) > 4:
        c, w = levels[-1]
        h, k = w.shape[0] // 2 * 2, w.shape[1] // 2 * 2
        pool = lambda a: (a[0:h:2, 0:k:2] + a[1:h:2, 0:k:2] + a[0:h:2, 1:k:2] + a[1:h:2, 1:k:2]) / 4
        levels.append((pool(c), pool(w)))
    c, w = levels[-1]
    fill = c / np.maximum(w, 1e-6)[..., None]
    fill = np.where(w[..., None] > 1e-6, fill, c.sum((0, 1)) / max(w.sum(), 1e-6))
    for c, w in reversed(levels[:-1]):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)
        up = np.pad(up, ((0, max(0, w.shape[0] - up.shape[0])), (0, max(0, w.shape[1] - up.shape[1])), (0, 0)), 'edge')[:w.shape[0], :w.shape[1]]
        trust = np.clip(w * 4, 0, 1)[..., None]
        fill = np.where(w[..., None] > 1e-6, c / np.maximum(w, 1e-6)[..., None], 0) * trust + up * (1 - trust)
    return fill


def periodic(rng, h, w, cells_y, cells_x):
    """Smooth noise that repeats in Y."""
    grid = rng.random((cells_y, cells_x + 2))
    y, x = np.arange(h) / h * cells_y, np.arange(w) / w * cells_x
    i, j = y.astype(int), x.astype(int)
    u, v = (y - i)[:, None], (x - j)[None]
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    a, b = grid[i % cells_y], grid[(i + 1) % cells_y]
    return (a[:, j] * (1 - v) + a[:, j + 1] * v) * (1 - u) + (b[:, j] * (1 - v) + b[:, j + 1] * v) * u


def bark():
    """Spruce bark: small overlapping scales, higher than wide, with snow blown into one side. Repeats in Y."""
    rng = np.random.default_rng(5)
    _, _, w, h = BARK
    y, x = np.mgrid[0:h, 0:w].astype('f4')
    warp = (periodic(rng, h, w, 60, 8) - 0.5) * 14
    size_x, size_y, rows = 20, 32, h // 32
    first, second, tone = np.full((h, w), 1e9, 'f4'), np.full((h, w), 1e9, 'f4'), np.zeros((h, w), 'f4')
    columns = w // size_x + 4
    jitter, shade = rng.random((rows, columns, 2)), rng.random((rows, columns))
    row, col = (y // size_y).astype(int), ((x + warp) // size_x).astype(int)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            r, c = row + di, col + dj
            k = jitter[r % rows, c % columns]
            dy = (r + 0.15 + 0.7 * k[..., 0]) * size_y - y
            dx = (c + 0.15 + 0.7 * k[..., 1]) * size_x - (x + warp)
            d = np.hypot(dx / size_x, dy / size_y)
            closer = d < first
            second = np.where(closer, first, np.minimum(second, d))
            tone = np.where(closer, shade[r % rows, c % columns], tone)
            first = np.where(closer, d, first)
    crack = np.clip((second - first) / 0.22, 0, 1)
    fine = periodic(rng, h, w, 512, 46)
    broad = periodic(rng, h, w, 16, 3)
    height = crack ** 0.6 * (0.6 + 0.4 * tone) + fine * 0.18
    colour = lin(52, 43, 38) + (lin(108, 94, 84) - lin(52, 43, 38)) * np.clip(tone * 0.6 + fine * 0.4, 0, 1)[..., None]
    lichen = np.clip((periodic(rng, h, w, 70, 7) - 0.62) * 4, 0, 1) * 0.35
    colour = colour + (lin(104, 112, 94) - colour) * lichen[..., None]
    colour = colour * (0.35 + 0.65 * crack[..., None]) * (0.8 + 0.4 * broad[..., None])
    drift = periodic(rng, h, w, 40, 4) * 0.55 + periodic(rng, h, w, 150, 14) * 0.3 + fine * 0.15
    snow = np.clip((drift + (x / w) ** 2 * 0.30 + (1 - crack) * 0.10 - 0.78) / 0.09, 0, 1)
    colour = colour + (lin(230, 235, 242) - colour) * snow[..., None]
    height = height + snow * 0.5
    slope_y = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    slope_x = np.gradient(height, axis=1)
    normal = np.dstack([-slope_x * 2.2, slope_y * 2.2, np.ones_like(height)])
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    packed = np.dstack([0.4 + 0.6 * np.maximum(crack, snow), 0.92 - 0.35 * snow, snow])
    return colour, normal * 0.5 + 0.5, packed


def save(name, image, quality, **options):
    path = asset(name)
    Image.fromarray(image).save(path, quality=quality, method=6, **options)
    print(f'{name}: {image.shape[1]}x{image.shape[0]}, {os.path.getsize(path) / 1024:.0f} KB', flush=True)


def to8(a):
    return np.round(np.clip(a, 0, 1) * 255).astype('u1')


def unit_map(n):
    n = n * 2 - 1
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5


def coverage(alpha, name):
    """How much of the silhouette is left at each mipmap level with a cut at 0.4."""
    line, a = [], alpha
    for _ in range(7):
        line.append(f'{(a > 0.4).mean():.3f}')
        a = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
    print(f'coverage at 0.4, {name}, by mipmap level:', ' '.join(line), flush=True)


def thicken(alpha):
    """Thin needles average to a low alpha. This keeps them above a cut of 0.4."""
    return np.clip(alpha * 1.35, 0, 1)


def atlas():
    data = np.load(os.path.join(CACHE, 'atlas.npz'))
    albedo, normal, packed = (data[k].astype('f4') for k in ('albedo', 'normal', 'packed'))
    tiers = os.path.join(CACHE, 'tiers.npz')
    if os.path.exists(tiers):
        tiers = np.load(tiers)
        for name in ('tier_a', 'tier_b'):
            x, y, w, h = CELLS[name]
            for key, image in (('albedo', albedo), ('normal', normal), ('packed', packed)):
                image[y:y + h, x:x + w] = tiers[f'{name}_{key}']
    alpha = thicken(albedo[..., 3])
    colour = albedo[..., :3]
    # Each cell on its own: neighbours must not bleed into each other.
    for x, y, w, h in CELLS.values():
        area = (slice(y, y + h), slice(x, x + w))
        weight = albedo[area][..., 3]
        if not weight.any():
            continue
        for image in (colour, normal, packed):
            image[area] = bleed(image[area], weight)
    x, y, w, h = BARK
    for image, strip in zip((colour, normal, packed), bark()):
        image[y:y + h, x:x + w] = strip
        image[y:y + h, x + w:192] = strip[:, -1:]
    alpha[:, :192] = 1
    coverage(alpha[:, 192:192 + 1792], 'fronds')
    save('branches_albedo.webp', np.dstack([to8(srgb(colour)), to8(alpha)]), 88, alpha_quality=95, exact=True)
    save('branches_normal.webp', to8(unit_map(normal)), 86)
    save('branches_packed.webp', to8(packed), 82)
    view = srgb(colour) * alpha[..., None] + np.array([0.45, 0.55, 0.68]) * (1 - alpha[..., None])
    Image.fromarray(to8(view)).save(os.path.join(SHOTS, 'atlas.png'))


def impostors():
    data = np.load(os.path.join(CACHE, 'impostors.npz'))
    albedo, normal = (data[k].astype('f4') for k in ('albedo', 'normal'))
    alpha = np.clip(albedo[..., 3] * 1.15, 0, 1)
    colour = albedo[..., :3]
    for x, y, w, h in data['cells']:
        area = (slice(y, y + h), slice(x, x + w))
        weight = albedo[area][..., 3]
        for image in (colour, normal):
            image[area] = bleed(image[area], weight)
    coverage(alpha[:1280], 'impostors')
    save('impostors_albedo.webp', np.dstack([to8(srgb(colour)), to8(alpha)]), 88, alpha_quality=95, exact=True)
    save('impostors_normal.webp', to8(unit_map(normal)), 88)
    view = srgb(colour) * alpha[..., None] + np.array([0.6, 0.68, 0.78]) * (1 - alpha[..., None])
    Image.fromarray(to8(view)).save(os.path.join(SHOTS, 'impostors.png'))


if __name__ == '__main__':
    {'atlas': atlas, 'impostors': impostors}[sys.argv[1]]()
