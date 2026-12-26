import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';
import type { Rng } from '../core/rng';

/** Placeholder brick: 4 x 8 bricks per tile. */
export function brickTexture(rng: Rng): DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const tint = Array.from({ length: 32 }, () => rng.range(0.65, 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = y >> 4;
      const shifted = (x + (row % 2) * 16) % size;
      const mortar = y % 16 < 2 || shifted % 32 < 2;
      const v = (mortar ? 0.45 : (tint[row * 4 + (shifted >> 5)] as number)) * rng.range(0.85, 1) * 255;
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  return finish(new DataTexture(data, size, size, RGBAFormat));
}

/** Placeholder asphalt: speckle. */
export function asphaltTexture(rng: Rng): DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = rng.range(0.55, 1) * 255;
    data.set([v, v, v, 255], i * 4);
  }
  return finish(new DataTexture(data, size, size, RGBAFormat));
}

function finish(texture: DataTexture): DataTexture {
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
