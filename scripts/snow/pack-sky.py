"""Packs a Poly Haven sky for the snow map.

  python scripts/snow/pack-sky.py rocky_ridge_puresky_4k.hdr

Keeps the half above the horizon. A colour c is stored as sqrt(c / (c + 1)), which keeps highlights up to about 60 in
8 bits. The sun itself is cut out: the game draws it, in the place its light comes from.
Prints where the sun was, as a turn from the centre of the picture.
"""
import os
import sys

import cv2
import numpy as np

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'world', 'snow', 'assets', 'sky.webp')

sky = cv2.imread(sys.argv[1], cv2.IMREAD_UNCHANGED)
h, w = sky.shape[:2]
top = sky[: h // 2]
light = cv2.GaussianBlur(top.max(axis=2), (0, 0), 3)
y, x = np.unravel_index(np.argmax(light), light.shape)
print(f'sun: turn {(x / w - 0.5) * 360:.1f} deg, height {90 - y / h * 180:.1f} deg, peak {top.max():.0f}')
print('median colour (rgb)', np.median(top.reshape(-1, 3), axis=0)[::-1], 'horizon', np.median(top[-40:].reshape(-1, 3), axis=0)[::-1])
# The glow around the sun stays, the disc goes.
limit = 12.0
peak = top.max(axis=2, keepdims=True)
top = top * np.minimum(1, limit / np.maximum(peak, 1e-6))
top = cv2.resize(top, (4096, 1024), interpolation=cv2.INTER_AREA)
packed = np.sqrt(top / (top + 1))
noise = np.random.default_rng(1).random(packed.shape) - 0.5
os.makedirs(os.path.dirname(OUT), exist_ok=True)
cv2.imwrite(OUT, np.clip(packed * 255 + noise * 0.7 + 0.5, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 90])
print(f'{os.path.getsize(OUT) / 1024:.0f} KB')
