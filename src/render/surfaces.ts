import { MeshLambertMaterial, MeshStandardMaterial, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import type { SharedUniforms, SurfaceFactory, WetKind } from '../core/types';
import { PUDDLE_TILE } from '../core/wetness';

const VERTEX_HEAD = /* glsl */ `
varying vec3 vNsrStraight;
varying vec3 vNsrWorld;
uniform float uBend;
uniform float uBendZ;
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
float nsrAhead = nsrWorld.z - uBendZ;
nsrWorld.x += uBend * nsrAhead * nsrAhead;
vNsrWorld = nsrWorld.xyz;
vec4 mvPosition = viewMatrix * nsrWorld;
gl_Position = projectionMatrix * mvPosition;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vNsrStraight;
varying vec3 vNsrWorld;
uniform float uTime;
uniform float uWetness;
uniform float uRipple;
uniform float uRoadRoughness;
uniform float uEmissiveScale;
uniform float uReflectionStrength;
uniform sampler2D uPuddleMap;
uniform sampler2D uReflectionMap;
uniform mat4 uReflectionMatrix;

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

const ROAD_WET = /* glsl */ `
float nsrPuddle = texture2D(uPuddleMap, vNsrStraight.xz / ${PUDDLE_TILE.toFixed(1)}).r;
float nsrWet = uWetness * mix(0.25, 1.0, nsrPuddle);
diffuseColor.rgb *= mix(1.0, 0.35, nsrWet);
roughnessFactor = mix(roughnessFactor * uRoadRoughness, 0.1, uWetness * nsrPuddle);
`;

const SURFACE_WET = /* glsl */ `
diffuseColor.rgb *= mix(1.0, 0.75, uWetness);
roughnessFactor *= mix(1.0, 0.7, uWetness);
`;

const ROAD_REFLECTION = /* glsl */ `
if (uReflectionStrength > 0.0) {
  vec4 nsrProj = uReflectionMatrix * vec4(vNsrWorld, 1.0);
  vec2 nsrUv = nsrProj.xy / nsrProj.w;
  float nsrBand = nsrNoise(vec2(vNsrStraight.x * 1.6, vNsrStraight.z * 5.0 + uTime * 3.0));
  float nsrFine = nsrNoise(vec2(vNsrStraight.x * 5.0 - uTime, vNsrStraight.z * 14.0));
  float nsrShift = (nsrBand * 0.65 + nsrFine * 0.35 - 0.5) * 0.22 * uRipple;
  vec3 nsrMirror = 0.5 * texture2D(uReflectionMap, nsrUv + vec2(0.0, nsrShift)).rgb
    + 0.25 * texture2D(uReflectionMap, nsrUv + vec2(0.002 * uRipple, nsrShift * 1.6)).rgb
    + 0.25 * texture2D(uReflectionMap, nsrUv + vec2(-0.002 * uRipple, nsrShift * 0.4)).rgb;
  float nsrFacing = clamp(normalize(cameraPosition - vNsrWorld).y, 0.0, 1.0);
  float nsrFresnel = mix(0.15, 0.95, pow(1.0 - nsrFacing, 3.0));
  outgoingLight = mix(outgoingLight, nsrMirror, clamp(nsrFresnel * nsrWet * uReflectionStrength, 0.0, 1.0));
}
`;

function replaceOnce(source: string, chunk: string, code: string): string {
  const token = `#include <${chunk}>`;
  if (!source.includes(token)) throw new Error(`three.js shader chunk ${chunk} is missing; surfaces.ts needs an update`);
  return source.replace(token, () => code.replace('$CHUNK', token));
}

export function createSurfaces(uniforms: SharedUniforms): SurfaceFactory {
  function bendVertex(shader: WebGLProgramParametersWithUniforms): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX_HEAD + replaceOnce(shader.vertexShader, 'project_vertex', VERTEX_BEND);
  }

  function bend<T extends Material>(material: T): T {
    material.onBeforeCompile = bendVertex;
    material.customProgramCacheKey = () => 'nsr-bend';
    return material;
  }

  return {
    bend,

    standard(params, wet: WetKind = 'surface', extension) {
      const material = new MeshStandardMaterial(params);
      material.onBeforeCompile = (shader) => {
        extension?.patch(shader);
        bendVertex(shader);
        let fragment = FRAGMENT_HEAD + shader.fragmentShader;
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
      material.customProgramCacheKey = () => `nsr-${wet}-${extension?.key ?? ''}`;
      return material;
    },

    flat(color, options = {}) {
      return bend(new MeshLambertMaterial({ color, flatShading: true, ...options }));
    },
  };
}
