"""Makes the tileable ground textures of the snow map. No outside source.

  python scripts/snow/make-ground.py

Red and green are the slope of the surface (0.5 is level), blue is its height. Everything repeats.
  loose.webp   4 m of untouched snow: wind ripples, soft lumps, crumbs
  packed.webp  4 m of driven snow: pressed plates, scraped ridges across the road
  tread.webp   0.32 m across and 0.64 m along one tyre track
"""
import os

import cv2
import numpy as np

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'world', 'snow', 'assets')
rng = np.random.default_rng(7)


def noise(n, beta, low, high, stretch=(1.0, 1.0)):
    """Tileable noise with a 1/f^beta spectrum between two frequencies in cycles per tile."""
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f * stretch[0], f * stretch[1])
    r = np.hypot(fx, fy)
    amp = np.where((r >= low) & (r <= high), 1 / np.maximum(r, 1) ** beta, 0)
    z = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * amp).real
    return z / z.std()


def blur(z, s):
    p = int(s * 4) + 2
    return cv2.GaussianBlur(np.pad(z, p, mode='wrap'), (0, 0), s)[p:-p, p:-p]


def crumbs(n, count, small, large):
    z = np.zeros((n, n))
    for _ in range(count):
        r = small + (large - small) * rng.random() ** 3
        cx, cy = rng.random(2) * n
        k = int(r) + 2
        ys, xs = np.mgrid[-k:k + 1, -k:k + 1]
        ix, iy = int(cx), int(cy)
        squash = 0.7 + 0.6 * rng.random()
        d = np.hypot((xs + ix - cx) * squash, ys + iy - cy) / r
        bump = np.sqrt(np.maximum(0, 1 - d * d)) * r * 0.6
        yy, xx = (ys + iy) % n, (xs + ix) % n
        z[yy, xx] = np.maximum(z[yy, xx], bump)
    return z


def save(name, z, metres_across, metres_along, strength=1.0):
    """z in metres."""
    h, w = z.shape
    dx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) / (2 * metres_across / w)
    dy = (np.roll(z, -1, 0) - np.roll(z, 1, 0)) / (2 * metres_along / h)
    lo, hi = np.percentile(z, [0.5, 99.5])
    rgb = np.stack([0.5 + dx * strength * 0.5, 0.5 + dy * strength * 0.5, (z - lo) / (hi - lo)], -1)
    path = os.path.join(OUT, name)
    cv2.imwrite(path, (np.clip(rgb, 0, 1)[..., ::-1] * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 88])
    print(name, f'{os.path.getsize(path) / 1024:.0f} KB, slope std {dx.std():.2f} {dy.std():.2f}')


N = 1024
PX = 4 / N

# Loose snow: soft pillows with a wind-cut side, and a little grain.
soft = noise(N, 2.2, 2, 24)
ripple = noise(N, 1.2, 8, 40, (0.45, 1.0))
loose = 0.016 * soft + 0.006 * np.where(ripple > 0, ripple, ripple * 0.4) + 0.0011 * noise(N, 0.7, 60, 400)
loose += 0.35 * PX * crumbs(N, 900, 1.5, 9)
save('loose.webp', blur(loose, 0.8), 4, 4)

# Packed snow: plates pressed flat, broken up by scrapes that run across the road.
plates = noise(N, 1.6, 6, 60, (0.55, 1.0))
plates = np.tanh(plates * 1.3)
scrape = noise(N, 0.9, 20, 120, (0.28, 1.0))
scrape = np.maximum(scrape, -0.3)
grain = noise(N, 0.6, 90, 420)
packed = 0.0055 * plates + 0.0035 * scrape + 0.0008 * grain + 0.5 * PX * crumbs(N, 1500, 1.2, 6)
save('packed.webp', blur(packed, 0.7), 4, 4)

# Tread: chevron bars pressed in, with broken edges.
w, h = 256, 512
ys, xs = np.mgrid[0:h, 0:w]
u = (xs + 0.5) / w * 2 - 1
v = ys / h
bars = 16
lean = np.abs(u) * 1.25
phase = (v * bars + lean + 0.5 * (u > 0)) % 1
wobble = cv2.resize(noise(256, 0.8, 4, 60), (w, h)) * 0.05
bar = 1 / (1 + np.exp(-(0.27 - np.abs(phase - 0.5 + wobble)) * 28))
groove = np.minimum(1, np.exp(-((np.abs(u) - 0.42) / 0.05) ** 2) + np.exp(-(u / 0.045) ** 2))
inside = 1 / (1 + np.exp((np.abs(u) - 0.86) * 30))
z = -0.011 * inside * (0.35 + 0.65 * bar) * (1 - 0.7 * groove) + 0.0012 * cv2.resize(noise(256, 0.6, 20, 120), (w, h))
z += 0.004 * np.exp(-((np.abs(u) - 0.93) / 0.05) ** 2)
save('tread.webp', cv2.GaussianBlur(z, (0, 0), 1.0), 0.32, 0.64, 0.8)
