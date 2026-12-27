import { Vector2 } from 'three';
import type { SurfaceExtension } from '../core/types';
import { TUNNEL } from './districts';
import { LAMP } from './layout';
import { WALL_METALNESS, WALL_TILE_METRES, type SurfaceTextures } from './surfaceTextures';

/** `wetness` above which it counts as raining: umbrellas are up and awnings drip. */
const RAINING = 0.65;
/** 1 while it rains, 0 on a dry street. Needs `uWetness`. */
export const CITY_RAINING = `step(${RAINING.toFixed(2)}, uWetness)`;
/** 0 in the rain .. 1 on a dry street. Needs `uWetness`. */
export const CITY_DRY = '(1.0 - smoothstep(0.0, 0.8, uWetness))';

/**
 * True in the mirror, whose camera is below the road, and in the small cube map that cars reflect. Nobody can make out
 * fine detail there, so walls and props keep their colours and lights and leave out textures, stains and rooms.
 */
export const CITY_ASIDE = '(cameraPosition.y < 0.0 || uStreetOn <= 0.0)';

type Patchable = Parameters<SurfaceExtension['patch']>[0];

/** Puts code around a three.js include, which stays in place for the render team's own patch. */
export function around(source: string, include: string, before: string, after = ''): string {
  const token = `#include <${include}>`;
  if (!source.includes(token)) throw new Error(`three.js shader chunk ${include} is missing; src/world needs an update`);
  return source.replace(token, () => `${before}\n${token}\n${after}`);
}

/** Render z from far to near of the tunnel and of the elevated road in view. Empty while far > near. */
export const ZONES = { uTunnel: { value: new Vector2(1, 0) }, uDeck: { value: new Vector2(1, 0) } };

export function bindZones(shader: Patchable): void {
  Object.assign(shader.uniforms, ZONES);
}

const f = (n: number) => n.toFixed(3);
const floats = (values: readonly number[]) => `float[](${values.map(f).join(', ')})`;

/** Wall and prop materials: eight layers, tinted by the caller. The albedo has a mean of 0.5, hence the 2. */
export const MATERIAL_LAYERS = /* glsl */ `
uniform highp sampler2DArray uWallAlbedo;
uniform highp sampler2DArray uWallDetail;
const float CITY_TILE[8] = ${floats(WALL_TILE_METRES)};
const float CITY_METAL[8] = ${floats(WALL_METALNESS)};
/** rgb: colour factor, a: roughness. bump: slope along u and v. */
vec4 cityMaterial(float layer, vec2 metres, out vec2 bump) {
  vec3 uv = vec3(metres / CITY_TILE[int(layer)], layer);
  vec4 detail = texture(uWallDetail, uv);
  bump = detail.rg * 2.0 - 1.0;
  return vec4(texture(uWallAlbedo, uv).rgb * 2.0, detail.b);
}
/** The same, for large walls: layers without a regular pattern blend with a shifted copy of themselves. */
vec4 cityWall(float layer, vec2 metres, out vec2 bump) {
  vec4 result = cityMaterial(layer, metres, bump);
  vec2 dx = dFdx(metres) / CITY_TILE[int(layer)];
  vec2 dy = dFdy(metres) / CITY_TILE[int(layer)];
  if (layer == 0.0 || layer == 2.0 || layer == 4.0 || layer == 5.0) {
    float k = smoothstep(0.35, 0.65, cityNoise(metres * 0.21 + 7.0));
    vec2 other = metres * 0.77 / CITY_TILE[int(layer)] + 0.37;
    result.rgb = mix(result.rgb, textureGrad(uWallAlbedo, vec3(other, layer), dx * 0.77, dy * 0.77).rgb * 2.0, k);
  }
  return result;
}
`;

export function bindMaterialLayers(shader: Patchable, textures: SurfaceTextures): void {
  shader.uniforms['uWallAlbedo'] = { value: textures.wallAlbedo };
  shader.uniforms['uWallDetail'] = { value: textures.wallDetail };
}

export const CITY_HASH = /* glsl */ `
float cityHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
export const CITY_NOISE = /* glsl */ `
${CITY_HASH}vec4 cityHash4(vec2 p) {
  vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
float cityNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 k = fract(p);
  k = k * k * (3.0 - 2.0 * k);
  return mix(mix(cityHash(i), cityHash(i + vec2(1.0, 0.0)), k.x),
    mix(cityHash(i + vec2(0.0, 1.0)), cityHash(i + vec2(1.0, 1.0)), k.x), k.y);
}
`;

/**
 * Street lamp light, worked out from the regular lamp spacing. Render only has real lights for the
 * nearest few lamps, so this takes over further away.
 */
export const LAMP_LIGHT = /* glsl */ `
uniform vec2 uTunnel;
uniform vec2 uDeck;
bool cityInside(vec2 zone, float z) { return z > zone.x && z < zone.y; }
/** Two rows of ceiling lamps, one pair per tunnel section. */
vec3 cityTunnelLight(vec3 p, vec3 n) {
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float x = i == 0 ? -${f(TUNNEL.lampX)} : ${f(TUNNEL.lampX)};
    float dz = mod(p.z, ${f(TUNNEL.section)}) - ${f(TUNNEL.section / 2)};
    vec3 d = vec3(x - p.x, ${f(TUNNEL.lampY)} - p.y, -dz);
    float r2 = dot(d, d) + 1.0;
    sum += (0.25 + max(dot(n, d) / sqrt(r2), 0.0)) / r2;
  }
  return vec3(0.72, 0.81, 0.9) * sum * uNight * 11.0;
}
vec3 cityLampLight(vec3 p, vec3 n, float distanceToCamera) {
  if (cityInside(uTunnel, p.z)) return abs(p.x) < 7.9 && p.y < 6.9 ? cityTunnelLight(p, n) : vec3(0.0);
  float fade = uNight * smoothstep(30.0, 80.0, distanceToCamera);
  if (fade <= 0.0) return vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    float offset = i == 0 ? ${f(LAMP.zLeft)} : ${f(LAMP.zRight)};
    float dz = mod(p.z + offset + ${f(LAMP.spacing / 2)}, ${f(LAMP.spacing)}) - ${f(LAMP.spacing / 2)};
    vec3 d = vec3(side * ${f(LAMP.headX)} - p.x, ${f(LAMP.headY)} - p.y, -dz);
    float r2 = dot(d, d) + 0.5;
    float r = sqrt(r2);
    sum += max(dot(n, d) / r, 0.0) * smoothstep(0.0, 0.5, d.y / r) / r2;
  }
  return vec3(0.68, 0.76, 0.85) * sum * fade * ${f(LAMP.intensity / Math.PI)};
}
`;
