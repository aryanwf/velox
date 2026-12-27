import { ShaderChunk, Vector2, Vector4, type IUniform } from 'three';
import type { SurfaceExtension } from '../../core/types';
import { TUNNEL_LIGHT } from './landmarks';
import { f } from './num';
import { LAMP, LAMPLIGHT, type CrossSection } from './section';

export type Patchable = Parameters<SurfaceExtension['patch']>[0];

export const MAX_CARS = 14;

/** One set for all materials of the map, written once per frame. */
export interface HighwayUniforms {
  /** Distance within the lap at render z = 0. */
  readonly uHwOrigin: IUniform<number>;
  /** Cars whose lamps light the road, the player first: offset, render z, brake 0..1, and 1 driving away or -1 towards us. */
  readonly uHwCars: IUniform<Vector4[]>;
  readonly uHwCarCount: IUniform<number>;
  /** Distance within the lap of the speed camera whose line is painted on the road. */
  readonly uHwCamera: IUniform<number>;
  /** Speed camera that is flashing: render z, and 0..1. */
  readonly uHwFlash: IUniform<Vector2>;
  /** 0 daylight .. 1 lamps on. */
  readonly uHwLamps: IUniform<number>;
}

export const createUniforms = (): HighwayUniforms => ({
  uHwOrigin: { value: 0 },
  uHwCars: { value: Array.from({ length: MAX_CARS }, () => new Vector4()) },
  uHwCarCount: { value: 0 },
  uHwLamps: { value: 1 },
  uHwCamera: { value: -1000 },
  uHwFlash: { value: new Vector2() },
});

export { f };

/** Puts code around a three.js include, which stays in place for the render team's own patch. */
export function around(source: string, include: string, before: string, after = ''): string {
  const token = `#include <${include}>`;
  if (!source.includes(token)) throw new Error(`three.js shader chunk ${include} is missing; src/world/highway needs an update`);
  return source.replace(token, () => `${before}\n${token}\n${after}`);
}

const POOL_TOKEN = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';

/**
 * Large surfaces work out all lamps and car lights themselves, so they skip the pool of real lights:
 * that would light them twice, costs more, and reaches only the nearest few lamps.
 */
export function withoutPool(fragment: string): string {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(POOL_TOKEN)) throw new Error('three.js lights_fragment_begin has changed; src/world/highway needs an update');
  // Neither sun nor sky reaches far into the tunnel.
  const dark = /* glsl */ `#include <lights_fragment_end>
    float hwDaylight = 1.0 - 0.95 * hwInside(vNsrStraight, hwLap(vNsrStraight.z));
    reflectedLight.directDiffuse *= hwDaylight;
    reflectedLight.directSpecular *= hwDaylight;
    reflectedLight.indirectDiffuse *= hwDaylight;
    reflectedLight.indirectSpecular *= hwDaylight;`;
  return fragment
    .replace('#include <lights_fragment_begin>', () => chunk.replace(POOL_TOKEN, '#if 0'))
    .replace('#include <lights_fragment_end>', () => dark);
}

export const NOISE = /* glsl */ `
float hwHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float hwNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 k = fract(p);
  k = k * k * (3.0 - 2.0 * k);
  return mix(mix(hwHash(i), hwHash(i + vec2(1.0, 0.0)), k.x),
    mix(hwHash(i + vec2(0.0, 1.0)), hwHash(i + vec2(1.0, 1.0)), k.x), k.y);
}
float hwFbm(vec2 p) {
  return 0.55 * hwNoise(p) + 0.3 * hwNoise(p * 2.1 + 17.3) + 0.15 * hwNoise(p * 4.3 + 5.1);
}
/** Share of a pixel of width w covered by a band around 0. Exact, so thin lines fade with distance and never flicker. */
float hwBand(float d, float halfWidth, float w) {
  return clamp((min(d + 0.5 * w, halfWidth) - max(d - 0.5 * w, -halfWidth)) / w, 0.0, 1.0);
}
float hwStripeSum(float t, float share) { return floor(t) * share + min(fract(t), share); }
/** The same for a band of length len at the start of every period. */
float hwStripe(float x, float period, float len, float w) {
  float a = (mod(x, period) - 0.5 * w) / period;
  float b = a + w / period;
  return (hwStripeSum(b, len / period) - hwStripeSum(a, len / period)) / (b - a);
}
`;

/**
 * Light of the lamps and of the cars, for a point p on the straight road (offset, height, render z), normal n and view v.
 * Returns what falls on the surface; gloss gets the mirrored share for damp and polished asphalt.
 */
export const lightCode = (c: CrossSection) => /* glsl */ `
uniform float uHwOrigin;
uniform float uHwLamps;
uniform vec2 uHwFlash;
uniform vec4 uHwCars[${MAX_CARS}];
uniform int uHwCarCount;

float hwLap(float z) { return mod(uHwOrigin - z, ${f(c.lap)}); }

${TUNNEL_LIGHT}
const vec3 HW_MEDIAN = vec3(${LAMPLIGHT.median.map(f).join(', ')});
const vec3 HW_VERGE = vec3(${LAMPLIGHT.verge.map(f).join(', ')});

void hwHead(vec3 d, vec3 n, vec3 v, float shine, vec3 color, inout vec3 light, inout vec3 gloss) {
  float r2 = dot(d, d);
  float r = sqrt(r2);
  vec3 l = d / r;
  // Flat glass lanterns: nothing above the horizontal, and a wide spread along the road.
  float beam = smoothstep(0.08, 0.55, l.y) / (r2 + 4.0);
  light += color * beam * max(dot(n, l), 0.0);
  float h = max(dot(n, normalize(l + v)), 0.0);
  gloss += color * smoothstep(0.0, 0.2, l.y) * pow(h, shine) * shine * 0.02 / (r + 6.0);
}

vec3 hwLamps(vec3 p, vec3 n, vec3 v, float shine, inout vec3 gloss) {
  vec3 light = vec3(0.0);
  float lapS = hwLap(p.z);
  float inside = hwInside(p, lapS);
  if (inside >= 1.0) return hwTunnelLamps(lapS, n);
  float phase = lapS / ${f(c.lampSpacing)};
  // Only the post before and the one after each point, and of the twin arms the one over this carriageway:
  // everything further away adds less than can be seen.
  float arm = p.x > ${f(c.median)} ? ${f(c.median + LAMP.medianArm)} : ${f(c.median - LAMP.medianArm)};
  float side = p.x > ${f(c.median)} ? ${f(c.vergeLamp)} : ${f(c.farLamp)};
  for (int i = 0; i <= 1; i++) {
    // The lap grows towards -z.
    float median = (floor(phase) + float(i) - phase) * ${f(-c.lampSpacing)};
    float verge = (floor(phase - 0.5) + 0.5 + float(i) - phase) * ${f(-c.lampSpacing)};
    hwHead(vec3(arm - p.x, ${f(LAMP.height)} - p.y, median), n, v, shine, HW_MEDIAN, light, gloss);
    hwHead(vec3(side - p.x, ${f(LAMP.height)} - p.y, verge), n, v, shine, HW_VERGE, light, gloss);
  }
  gloss *= uHwLamps * (1.0 - inside);
  light = light * uHwLamps * ${f(LAMPLIGHT.strength)};
  if (uHwFlash.y > 0.0) {
    // The cameras hang in a row over our lanes; one light in their middle will do.
    vec3 d = vec3(clamp(p.x, -7.2, 3.6) - p.x, 6.4 - p.y, uHwFlash.x - p.z);
    float r2 = dot(d, d);
    light += vec3(0.86, 0.93, 1.0) * uHwFlash.y * 420.0 * max(dot(n, d) / sqrt(r2), 0.0) / (r2 + 12.0);
  }
  return mix(light, hwTunnelLamps(lapS, n), inside);
}

/** Head and tail lamps of nearby cars on the road. */
vec3 hwCars(vec3 p) {
  vec3 light = vec3(0.0);
  for (int i = 0; i < uHwCarCount; i++) {
    vec4 car = uHwCars[i];
    float ahead = (car.y - p.z) * car.w - 2.2;
    float side = p.x - car.x;
    if (abs(ahead) > 90.0 || abs(side) > 24.0) continue;
    if (ahead > 0.0) {
      float spread = 1.0 + 0.14 * ahead;
      light += vec3(1.0, 0.985, 0.96) * smoothstep(0.0, 5.0, ahead) * exp(-ahead / 26.0 - side * side / (spread * spread)) * 2.1;
    } else {
      float back = -ahead - 4.4;
      float r2 = side * side * 0.55 + max(back, 0.0) * max(back, 0.0);
      float red = 0.16 / (1.0 + r2 * 0.5) + car.z * 1.5 / (1.0 + r2 * 0.055);
      light += vec3(1.0, 0.035, 0.05) * red * smoothstep(-1.6, 0.6, back) * exp(-p.y);
    }
  }
  return light * uHwLamps;
}
`;

export function bindHighway(shader: Patchable, uniforms: HighwayUniforms): void {
  Object.assign(shader.uniforms, uniforms);
}
