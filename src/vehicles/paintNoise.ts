import { DataTexture, HalfFloatType, DataUtils, LinearFilter, RepeatWrapping, RGFormat } from 'three';
import type { Rng } from '../core/rng';

/** Cells before the noise repeats. */
const SIZE = 256;
/** How far apart two neighbouring layers in depth lie in the texture. */
const LAYER = [37, 17] as const;

/**
 * The noise of the paint, worked out once. Red is a random value per cell, green the one of the same cell a layer
 * deeper, so that one filtered look at the texture gives all eight corners of a cell in space.
 */
export function paintNoiseTexture(rng: Rng): DataTexture {
  const cells = Float32Array.from({ length: SIZE * SIZE }, () => rng.next());
  const at = (x: number, y: number) => cells[(y % SIZE) * SIZE + (x % SIZE)]!;
  const data = new Uint16Array(SIZE * SIZE * 2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 2;
      data[o] = DataUtils.toHalfFloat(at(x, y));
      data[o + 1] = DataUtils.toHalfFloat(at(x + LAYER[0], y + LAYER[1]));
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGFormat, HalfFloatType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const BAKED = /* glsl */ `
uniform sampler2D uPaintNoise;
float carNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 at = i.xy + i.z * vec2(${LAYER.map((n) => n.toFixed(1)).join(', ')}) + f.xy + 0.5;
  vec2 both = textureLod(uPaintNoise, at / ${SIZE.toFixed(1)}, 0.0).rg;
  return mix(both.x, both.y, f.z);
}
/** For slopes. Filtering in hardware moves in 256 steps from cell to cell, which would show in a reflection. */
float carNoiseSmooth(vec3 p) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec2 a = i.xy + i.z * ivec2(${LAYER.join(', ')});
  vec2 lo = mix(texelFetch(uPaintNoise, a & ${SIZE - 1}, 0).rg, texelFetch(uPaintNoise, (a + ivec2(1, 0)) & ${SIZE - 1}, 0).rg, f.x);
  vec2 hi = mix(texelFetch(uPaintNoise, (a + ivec2(0, 1)) & ${SIZE - 1}, 0).rg, texelFetch(uPaintNoise, (a + 1) & ${SIZE - 1}, 0).rg, f.x);
  vec2 both = mix(lo, hi, f.y);
  return mix(both.x, both.y, f.z);
}
`;

/**
 * Lets a paint shader read its noise instead of working it out from eight hashes each time, which a pixel of paint does
 * more than a dozen times. It looks the same: only the places of scratches and stains are others.
 */
export function withBakedNoise(code: string): string {
  const from = code.indexOf('float carNoise(vec3 p) {');
  const to = code.indexOf('\n}', from);
  if (from < 0 || to < 0) throw new Error('heroMaterial.ts: carNoise() is not where paintNoise.ts looks for it');
  const baked = code.slice(0, from) + BAKED + code.slice(to + 2);
  // The one place that takes slopes of it.
  return baked.replace(/float height = [^;]+;/, (sum) => sum.replaceAll('carNoise(', 'carNoiseSmooth('));
}
