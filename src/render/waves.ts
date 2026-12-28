import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import type { Rng } from '../core/rng';

const SIZE = 256;
const WAVES = 48;
/** Slopes are stored in units of their standard deviation, up to this many. */
export const WAVE_RANGE = 4;

/**
 * Tileable water slopes: red and green hold the slope, blue its mean square. The mip chain averages all three,
 * so a shader can tell how much slope it can no longer see at a distance and blur the reflection by that amount.
 */
export function createWaveTexture(rng: Rng): DataTexture {
  const waves = Array.from({ length: WAVES }, () => {
    const cycles = 3 * 10 ** rng.next();
    const angle = rng.range(0, Math.PI * 2);
    return { x: Math.round(cycles * Math.cos(angle)), y: Math.round(cycles * Math.sin(angle)), phase: rng.range(0, Math.PI * 2) };
  });
  const slopes = new Float32Array(SIZE * SIZE * 2);
  let square = 0;
  for (const { x, y, phase } of waves) {
    const length = Math.hypot(x, y) || 1;
    // Many texels lie at the same x * i + y * j, so each cosine is found once.
    const lowest = (Math.min(0, x) + Math.min(0, y)) * (SIZE - 1);
    const count = (Math.abs(x) + Math.abs(y)) * (SIZE - 1) + 1;
    const across = new Float64Array(count);
    const up = new Float64Array(count);
    for (let n = 0; n < count; n++) {
      const c = Math.cos(((lowest + n) / SIZE) * Math.PI * 2 + phase);
      across[n] = (c * x) / length;
      up[n] = (c * y) / length;
    }
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const n = x * i + y * j - lowest;
        const at = (j * SIZE + i) * 2;
        slopes[at] = slopes[at]! + across[n]!;
        slopes[at + 1] = slopes[at + 1]! + up[n]!;
      }
    }
  }
  for (const v of slopes) square += v * v;
  const unit = 1 / Math.sqrt(square / slopes.length);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = slopes[i * 2]! * unit;
    const y = slopes[i * 2 + 1]! * unit;
    data[i * 4] = byte(x / (2 * WAVE_RANGE) + 0.5);
    data[i * 4 + 1] = byte(y / (2 * WAVE_RANGE) + 0.5);
    data[i * 4 + 2] = byte((x * x + y * y) / 2 / (2 * WAVE_RANGE));
    data[i * 4 + 3] = 255;
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  return texture;
}
