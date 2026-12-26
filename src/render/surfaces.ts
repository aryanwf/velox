import {
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type IUniform,
  type Material,
  type Matrix4,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { PATH_SAMPLES } from '../core/space';
import { SQUEEZE, TRACK_STEP } from '../core/track';
import type { Placement, SharedUniforms, SurfaceFactory, WetKind } from '../core/types';
import { PUDDLE_TILE } from '../core/wetness';
import { WAVE_RANGE } from './waves';

/** Used by the code in this file only, so they are not part of SharedUniforms. */
export interface RoadUniforms {
  readonly uWaves: IUniform<Texture | null>;
  readonly uReflectionDepth: IUniform<Texture | null>;
  readonly uReflectionInverse: IUniform<Matrix4>;
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vNsrStraight;
varying vec3 vNsrWorld;
varying vec2 vNsrTurn;
uniform highp sampler2D uPath;
uniform float uPathZ;

/** Repeats RoadSpace.place(): the curve at one z of the straight street. */
struct NsrRoad { vec2 at; vec2 turn; float curvature; float height; float grade; float tilt; float edge; };

NsrRoad nsrRoad(float z) {
  float at = (uPathZ - z) / ${TRACK_STEP.toFixed(1)};
  float inside = clamp(at, 0.0, ${(PATH_SAMPLES - 1).toFixed(1)});
  int i = int(min(floor(inside), ${(PATH_SAMPLES - 2).toFixed(1)}));
  float t = inside - float(i);
  float past = (at - inside) * ${TRACK_STEP.toFixed(1)};
  vec4 a = texelFetch(uPath, ivec2(i, 0), 0);
  vec4 b = texelFetch(uPath, ivec2(i + 1, 0), 0);
  vec4 c = texelFetch(uPath, ivec2(i, 1), 0);
  vec4 d = texelFetch(uPath, ivec2(i + 1, 1), 0);
  float t2 = t * t;
  float t3 = t2 * t;
  float h01 = 3.0 * t2 - 2.0 * t3;
  float h10 = (t3 - 2.0 * t2 + t) * ${TRACK_STEP.toFixed(1)};
  float h11 = (t3 - t2) * ${TRACK_STEP.toFixed(1)};
  float heading = mix(a.z, b.z, t) + 0.5 * (b.w - a.w) * (t2 - t) * ${TRACK_STEP.toFixed(1)};
  NsrRoad r;
  r.turn = vec2(sin(heading), cos(heading));
  r.at = mix(a.xy, b.xy, h01) + h10 * vec2(sin(a.z), -cos(a.z)) + h11 * vec2(sin(b.z), -cos(b.z)) + past * vec2(r.turn.x, -r.turn.y);
  r.curvature = mix(a.w, b.w, t);
  r.grade = mix(c.y, d.y, t);
  r.height = mix(c.x, d.x, h01) + h10 * c.y + h11 * d.y + past * r.grade;
  r.tilt = tan(mix(c.z, d.z, t));
  r.edge = c.w;
  return r;
}

/** Repeats drawnOffset() in track.ts. */
float nsrOffset(float x, float k) {
  float u = x * k;
  if (u <= ${SQUEEZE.from.toFixed(3)}) return x;
  return (${SQUEEZE.from.toFixed(3)} + ${SQUEEZE.room.toFixed(3)} * (1.0 - exp((${SQUEEZE.from.toFixed(3)} - u) / ${SQUEEZE.room.toFixed(3)}))) / k;
}

vec3 nsrTurned(vec3 v, vec2 turn) {
  return vec3(v.x * turn.y - v.z * turn.x, v.y, v.x * turn.x + v.z * turn.y);
}
`;

const VERTEX_BEND = /* glsl */ `
vec4 nsrWorld = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  nsrWorld = batchingMatrix * nsrWorld;
#endif
#ifdef USE_INSTANCING
  nsrWorld = instanceMatrix * nsrWorld;
#endif
nsrWorld = modelMatrix * nsrWorld;
vNsrStraight = nsrWorld.xyz;
vNsrTurn = vec2(0.0, 1.0);
/** Change of height per metre along x and z, for the normals. */
vec2 nsrSlope = vec2(0.0);
#if defined(NSR_ROAD)
  NsrRoad nsrAt = nsrRoad(nsrWorld.z);
  float nsrX = nsrOffset(nsrWorld.x, nsrAt.curvature);
  nsrWorld.y += nsrAt.height - nsrAt.tilt * clamp(nsrWorld.x, -nsrAt.edge, nsrAt.edge);
  nsrSlope = vec2(abs(nsrWorld.x) < nsrAt.edge ? -nsrAt.tilt : 0.0, -nsrAt.grade);
  nsrWorld.xz = nsrAt.at + nsrX * vec2(nsrAt.turn.y, nsrAt.turn.x);
  vNsrTurn = nsrAt.turn;
#elif defined(NSR_RIGID)
  vec4 nsrAnchor = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_BATCHING
    nsrAnchor = batchingMatrix * nsrAnchor;
  #endif
  #ifdef USE_INSTANCING
    nsrAnchor = instanceMatrix * nsrAnchor;
  #endif
  nsrAnchor = modelMatrix * nsrAnchor;
  NsrRoad nsrAt = nsrRoad(nsrAnchor.z);
  float nsrX = nsrOffset(nsrAnchor.x, nsrAt.curvature);
  vec3 nsrFrom = nsrWorld.xyz - nsrAnchor.xyz;
  nsrWorld.y += nsrAt.height - nsrAt.tilt * clamp(nsrAnchor.x, -nsrAt.edge, nsrAt.edge);
  #ifdef NSR_VEHICLE
    nsrSlope = vec2(-nsrAt.tilt, -nsrAt.grade);
    nsrWorld.y += dot(nsrSlope, nsrFrom.xz);
  #endif
  nsrWorld.xz = nsrAt.at + nsrX * vec2(nsrAt.turn.y, nsrAt.turn.x) + nsrTurned(nsrFrom, nsrAt.turn).xz;
  vNsrTurn = nsrAt.turn;
#endif
vNsrWorld = nsrWorld.xyz;
vec4 mvPosition = viewMatrix * nsrWorld;
gl_Position = projectionMatrix * mvPosition;
`;

/** The normal was worked out for the straight street; this leans and turns it with the road. */
const VERTEX_NORMAL = /* glsl */ `
#ifndef FLAT_SHADED
  vec3 nsrNormal = transpose(mat3(viewMatrix)) * vNormal;
  nsrNormal.xz -= nsrSlope * nsrNormal.y;
  vNormal = mat3(viewMatrix) * nsrTurned(nsrNormal, vNsrTurn);
#endif
`;

const VERTEX_SHADOW = /* glsl */ `
#ifdef USE_SHADOWMAP
  worldPosition = nsrWorld;
#endif
#include <shadowmap_vertex>
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vNsrStraight;
varying vec3 vNsrWorld;
varying vec2 vNsrTurn;
uniform float uTime;
uniform float uWetness;
uniform float uRipple;
uniform float uRoadRoughness;
uniform float uEmissiveScale;
uniform float uReflectionStrength;
uniform sampler2D uPuddleMap;
uniform sampler2D uReflectionMap;
uniform mat4 uReflectionMatrix;
uniform sampler2D uReflectionDepth;
uniform mat4 uReflectionInverse;

/**
 * What a polished surface sees of the street in this direction, taken from the road's mirror image. Alpha is 0 where
 * the mirror has no answer: behind the camera, outside its view, or where a vehicle blocks it. For vehicle materials.
 */
vec4 nsrStreet(vec3 dir, float rough) {
  if (uReflectionStrength <= 0.0 || dir.z > -0.05 || dir.y < 0.0) return vec4(0.0);
  vec3 eye = vec3(cameraPosition.x, -cameraPosition.y, cameraPosition.z);
  vec4 p = uReflectionMatrix * vec4(eye + dir * 60.0, 1.0);
  vec2 uv = p.xy / p.w;
  vec2 inside = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(1.0), vec2(0.88), uv);
  vec4 hit = uReflectionInverse * vec4(uv, textureLod(uReflectionDepth, uv, 0.0).r, 1.0);
  float clear_ = smoothstep(11.0, 17.0, distance(hit.xyz / hit.w, eye));
  float lod = log2(1.0 + rough * float(textureSize(uReflectionMap, 0).y) * 0.35);
  return vec4(textureLod(uReflectionMap, uv, lod).rgb, inside.x * inside.y * clear_);
}

/** Direction on the straight street to direction as drawn. */
vec3 nsrAlongRoad(vec3 v) {
  return vec3(v.x * vNsrTurn.y - v.z * vNsrTurn.x, v.y, v.x * vNsrTurn.x + v.z * vNsrTurn.y);
}
/** Direction as drawn, such as towards the camera, to direction on the straight street. */
vec3 nsrStraighten(vec3 v) {
  return vec3(v.x * vNsrTurn.y + v.z * vNsrTurn.x, v.y, v.z * vNsrTurn.y - v.x * vNsrTurn.x);
}

float nsrHash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

/** Repeats every 1024 cells in y, so any whole number of cells per metre survives an origin shift. */
float nsrNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  i.y = mod(i.y, 1024.0);
  float j = mod(i.y + 1.0, 1024.0);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(nsrHash(i), nsrHash(i + vec2(1.0, 0.0)), f.x),
    mix(nsrHash(vec2(i.x, j)), nsrHash(vec2(i.x + 1.0, j)), f.x),
    f.y);
}
`;

const ROAD_HEAD = /* glsl */ `
uniform sampler2D uWaves;

/** Adds one layer of waves of the given steepness: xy is the slope, z the variance too fine to see from here. */
void nsrWaves(inout vec3 water, vec2 uv, float steepness) {
  vec3 w = texture2D(uWaves, uv).xyz;
  vec2 slope = (w.xy - 0.5) * ${(2 * WAVE_RANGE).toFixed(1)};
  float hidden = max(w.z * ${(2 * WAVE_RANGE).toFixed(1)} - 0.5 * dot(slope, slope), 0.0);
  water += vec3(slope * steepness, hidden * steepness * steepness);
}

/** Rings from raindrops, one drop per cell. A whole number of cells per metre keeps them steady at an origin shift. */
vec2 nsrRings(vec2 p, float cells) {
  p *= cells;
  vec2 id = floor(p);
  id.y = mod(id.y, 1024.0);
  float seed = nsrHash(id + cells);
  float clock = uTime * 1.4 + seed * 7.0;
  float age = fract(clock);
  float drop = nsrHash(id + floor(clock) * 1.7 + 3.1);
  vec2 centre = 0.35 + 0.3 * vec2(drop, fract(drop * 57.3));
  vec2 d = fract(p) - centre;
  float r = length(d);
  float wave = (r - age * 0.33) * 26.0;
  return d / max(r, 0.001) * wave * exp(-wave * wave) * (1.0 - age) * (1.0 - age) * step(0.35, seed);
}

vec2 nsrMirrorUv(vec3 view, vec2 slope, float reach) {
  vec3 ray = reflect(-view, normalize(vec3(-slope.x, 1.0, -slope.y)));
  ray.y = max(ray.y, 0.01);
  vec4 p = uReflectionMatrix * vec4(vNsrWorld + ray * reach, 1.0);
  return p.xy / p.w;
}

/** Metres from the road to whatever the mirror shows there. */
float nsrReachAt(vec2 uv) {
  vec4 hit = uReflectionInverse * vec4(uv, texture2D(uReflectionDepth, uv).r, 1.0);
  return clamp(distance(hit.xyz / hit.w, vNsrWorld), 0.2, 80.0);
}
`;

const ROAD_WET = /* glsl */ `
float nsrPuddle = texture2D(uPuddleMap, vNsrStraight.xz / ${PUDDLE_TILE.toFixed(1)}).r;
// A thin film reaches further than the standing water that the simulation feels.
nsrPuddle = smoothstep(0.06, 0.4, nsrPuddle + 0.16 * (nsrNoise(vNsrStraight.xz * 3.0) - 0.5));
float nsrWet = uWetness * mix(0.3, 1.0, nsrPuddle);
diffuseColor.rgb *= mix(1.0, 0.35, nsrWet);
roughnessFactor = mix(roughnessFactor * uRoadRoughness, 0.1, uWetness * nsrPuddle);
`;

/**
 * The view ray is reflected off the actual water slope and followed as far as the mirrored object is away,
 * so reflections stay sharp at the contact point and stretch into vertical streaks for tall, distant lights.
 */
const ROAD_REFLECTION = /* glsl */ `
if (uReflectionStrength > 0.0) {
  vec3 nsrView = normalize(cameraPosition - vNsrWorld);
  vec2 nsrPos = vNsrStraight.xz;
  vec3 nsrWater = vec3(0.0);
  float nsrChop = mix(0.35, 1.0, nsrPuddle);
  nsrWaves(nsrWater, nsrPos / 2.0 + uTime * vec2(0.13, 0.21), 0.026 * uRipple * nsrChop);
  nsrWaves(nsrWater, nsrPos.yx / 8.0 - uTime * vec2(0.05, 0.03), mix(0.0025, 0.022, uRipple));
  float nsrPixel = max(length(dFdx(nsrPos)), length(dFdy(nsrPos)));
  float nsrNear = uRipple * smoothstep(0.035, 0.006, nsrPixel);
  if (nsrNear > 0.0) nsrWater.xy += (nsrRings(nsrPos, 2.0) + nsrRings(nsrPos + 0.37, 3.0)) * 0.3 * nsrNear;
  // Damp asphalt is rough at a scale far below a pixel.
  nsrWater.z += pow(mix(0.11, 0.004 + 0.018 * uRipple, nsrPuddle), 2.0);

  // Twice, because the bent ray usually ends on a different object than the straight one.
  float nsrReach = nsrReachAt(nsrMirrorUv(nsrView, vec2(0.0), 1.0));
  nsrReach = nsrReachAt(nsrMirrorUv(nsrView, nsrWater.xy, nsrReach));

  vec2 nsrAlong = normalize(nsrView.xz) * sqrt(nsrWater.z);
  vec2 nsrA = nsrMirrorUv(nsrView, nsrWater.xy - nsrAlong, nsrReach);
  vec2 nsrB = nsrMirrorUv(nsrView, nsrWater.xy + nsrAlong, nsrReach);
  vec2 nsrMid = 0.5 * (nsrA + nsrB);
  vec2 nsrStep = 0.4 * (nsrB - nsrA);
  // Anisotropic filtering smears along the streak only, so its width stays that of the light.
  vec2 nsrWide = vec2(max(length(nsrStep) * 0.12, 0.0004), 0.0);
  vec2 nsrLong = vec2(nsrStep.x, abs(nsrStep.y) < 0.0004 ? 0.0004 : nsrStep.y);
  vec3 nsrMirror = 0.33 * (textureGrad(uReflectionMap, nsrMid - 0.5 * nsrStep, nsrWide, nsrLong).rgb
      + textureGrad(uReflectionMap, nsrMid + 0.5 * nsrStep, nsrWide, nsrLong).rgb)
    + 0.17 * (textureGrad(uReflectionMap, nsrMid - 1.6 * nsrStep, nsrWide, nsrLong).rgb
      + textureGrad(uReflectionMap, nsrMid + 1.6 * nsrStep, nsrWide, nsrLong).rgb);

  float nsrFacing = clamp(dot(nsrView, normalize(vec3(-nsrWater.x, 1.0, -nsrWater.y))), 0.0, 1.0);
  float nsrFresnel = 0.035 + 0.965 * pow(1.0 - nsrFacing, 3.3);
  // The mirror already shows the lamps; their analytic highlight would draw them a second time as a pale round patch.
  outgoingLight -= totalSpecular * uReflectionStrength;
  outgoingLight = mix(outgoingLight, nsrMirror, nsrFresnel * mix(nsrWet, uWetness, 0.6 * nsrFresnel) * uReflectionStrength);
}
`;
const SURFACE_WET = /* glsl */ `
diffuseColor.rgb *= mix(1.0, 0.75, uWetness);
roughnessFactor *= mix(1.0, 0.7, uWetness);
`;

function replaceOnce(source: string, chunk: string, code: string): string {
  const token = `#include <${chunk}>`;
  if (!source.includes(token)) throw new Error(`three.js shader chunk ${chunk} is missing; surfaces.ts needs an update`);
  return source.replace(token, () => code.replace('$CHUNK', token));
}

const DEFINES: Readonly<Record<Placement, string>> = {
  road: '#define NSR_ROAD\n',
  rigid: '#define NSR_RIGID\n',
  vehicle: '#define NSR_RIGID\n#define NSR_VEHICLE\n',
  fixed: '',
};

export function createSurfaces(uniforms: SharedUniforms, road: RoadUniforms): SurfaceFactory {
  function placeVertex(shader: WebGLProgramParametersWithUniforms, placement: Placement): void {
    Object.assign(shader.uniforms, uniforms);
    const lit = shader.vertexShader.includes('#include <normal_vertex>');
    const code = lit ? VERTEX_BEND + VERTEX_NORMAL : VERTEX_BEND;
    let vertex = replaceOnce(shader.vertexShader, 'project_vertex', code);
    // Shadows are looked up where the surface is drawn, not where it stands on the straight street.
    vertex = vertex.replace('#include <shadowmap_vertex>', () => VERTEX_SHADOW);
    shader.vertexShader = DEFINES[placement] + VERTEX_HEAD + vertex;
  }

  function bend<T extends Material>(material: T, placement: Placement = 'road'): T {
    material.onBeforeCompile = (shader) => placeVertex(shader, placement);
    material.customProgramCacheKey = () => `nsr-bend-${placement}`;
    material.userData['placement'] = placement;
    return material;
  }

  return {
    bend,

    depth(extension, placement = 'road', params = {}) {
      const material = new MeshDepthMaterial(params);
      material.onBeforeCompile = (shader) => {
        extension?.patch(shader);
        placeVertex(shader, placement);
      };
      material.customProgramCacheKey = () => `nsr-depth-${placement}-${extension?.key ?? ''}`;
      return material;
    },

    standard(params, wet: WetKind = 'surface', extension, placement = 'road') {
      const material = new MeshStandardMaterial(params);
      material.userData['placement'] = placement;
      material.onBeforeCompile = (shader) => {
        extension?.patch(shader);
        placeVertex(shader, placement);
        Object.assign(shader.uniforms, road);
        let fragment = FRAGMENT_HEAD + (wet === 'road' ? ROAD_HEAD : '') + shader.fragmentShader;
        const wetCode = wet === 'road' ? ROAD_WET : wet === 'surface' ? SURFACE_WET : '';
        fragment = replaceOnce(fragment, 'roughnessmap_fragment', `$CHUNK\n${wetCode}`);
        fragment = replaceOnce(
          fragment,
          'emissivemap_fragment',
          /* glsl */ `$CHUNK
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            totalEmissiveRadiance *= vColor.rgb;
          #endif
          totalEmissiveRadiance *= uEmissiveScale;`,
        );
        if (wet === 'road') fragment = replaceOnce(fragment, 'opaque_fragment', `${ROAD_REFLECTION}\n$CHUNK`);
        shader.fragmentShader = fragment;
      };
      material.customProgramCacheKey = () => `nsr-${wet}-${placement}-${extension?.key ?? ''}`;
      return material;
    },

    flat(color, options = {}, placement = 'road') {
      return bend(new MeshLambertMaterial({ color, flatShading: true, ...options }), placement);
    },
  };
}
