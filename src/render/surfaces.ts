import {
  MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderChunk,
  type Color,
  type CubeTexture,
  type IUniform,
  type Material,
  type Matrix4,
  type Texture,
  type Vector3,
  type Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { SharedUniforms, SurfaceFactory, WetKind } from '../core/types';
import { PUDDLE_TILE } from '../core/wetness';
import { TRACKS_LENGTH, TRACKS_WIDTH } from './tyreTracks';
import { LIT_VEHICLES } from './vehicleLights';
import { sunlightGlsl, type SunUniforms } from './sunShadows';
import { WAVE_RANGE } from './waves';

/** Used by the code in this file only, so they are not part of SharedUniforms. */
export interface RoadUniforms {
  readonly uWaves: IUniform<Texture | null>;
  readonly uReflectionDepth: IUniform<Texture | null>;
  readonly uReflectionInverse: IUniform<Matrix4>;
  /** VehicleLights.place and .shine. */
  readonly uCarPlace: IUniform<Vector4[]>;
  readonly uCarShine: IUniform<Vector4[]>;
}

/** Set before the first frame, when shaders are built; see SunShadows. */
export interface SunSetup {
  /** 0 without shadow maps: no shader pays for them then. */
  cascades: number;
  taps: number;
  /** The map has a sun, so fog is tinted towards it. */
  sunFog: boolean;
  readonly uFogSun: IUniform<Color>;
  readonly uSunDirection: IUniform<Vector3>;
}

export interface Surfaces extends SurfaceFactory {
  /** The same surface for drawing shadow maps, or null when this material casts none. */
  shadowTwin(material: Material): Material | null;
}

/** The captured street, read through nsrStreet(). */
export interface StreetUniforms {
  readonly uStreetA: IUniform<CubeTexture | null>;
  readonly uStreetB: IUniform<CubeTexture | null>;
  readonly uStreetPosA: IUniform<Vector3>;
  readonly uStreetPosB: IUniform<Vector3>;
  readonly uStreetMix: IUniform<number>;
  readonly uStreetOn: IUniform<number>;
  readonly uStreetGlow: IUniform<Color>;
}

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
uniform sampler2D uTyreTracks;
uniform sampler2D uReflectionMap;
uniform mat4 uReflectionMatrix;

uniform samplerCube uStreetA;
uniform samplerCube uStreetB;
uniform vec3 uStreetPosA;
uniform vec3 uStreetPosB;
uniform float uStreetMix;
uniform float uStreetOn;
uniform vec3 uStreetGlow;

/**
 * What a polished surface sees of the street in this direction: the captured cube map, projected onto the two walls of
 * the street so that lamps and signs slide over the paint correctly. For vehicle materials. rough is 0 for a mirror.
 * Alpha is 0 when there is no street to see, as in the garage.
 */
vec4 nsrStreet(vec3 dir, float rough) {
  if (uStreetOn <= 0.0) return vec4(0.0);
  // The road below is wet and dark: it shows a dim copy of what is above.
  float below = dir.y < 0.0 ? mix(0.05, 0.3, uWetness) : 1.0;
  vec3 d = normalize(vec3(dir.x, abs(dir.y) + 0.001, dir.z));
  vec3 wall = (vec3(sign(d.x) * 10.6, 45.0, vNsrWorld.z + sign(d.z) * 90.0) - vNsrWorld) / (abs(d) * sign(d) + vec3(0.00001));
  float t = min(min(abs(wall.x), abs(wall.y)), abs(wall.z));
  vec3 hit = vNsrWorld + d * t;
  float lod = clamp(log2(1.0 + rough * float(textureSize(uStreetB, 0).x) * 0.6), 0.0, 7.0);
  vec3 seen = mix(textureLod(uStreetA, hit - uStreetPosA, lod).rgb, textureLod(uStreetB, hit - uStreetPosB, lod).rgb, uStreetMix);
  // Haze is added after the scene is drawn, so the capture does not have it.
  float along = d.z * d.z;
  seen += uStreetGlow * along * along * exp(-d.y * d.y / (0.03 + 0.1 * rough));
  return vec4(min(seen, vec3(12.0)) * below, 1.0);
}

/** Tyre tracks at a place on the straight street: snow pressed down, rubber, water pushed aside, snow piled up. */
vec4 nsrTracks(vec2 straight) {
  // Further ahead the texture already shows the road behind the player.
  float seen = smoothstep(82.0, 60.0, cameraPosition.z - vNsrWorld.z) * step(abs(straight.x), ${(TRACKS_WIDTH / 2).toFixed(1)});
  if (seen <= 0.0) return vec4(0.0);
  return texture2D(uTyreTracks, vec2(straight.x / ${TRACKS_WIDTH.toFixed(1)} + 0.5, straight.y / ${TRACKS_LENGTH.toFixed(1)})) * seen;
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

/** uNight may also be declared by an extension, so this one has its own name. */
const LIGHT_HEAD = /* glsl */ `
uniform float uCarNight;
uniform vec4 uCarPlace[${LIT_VEHICLES}];
uniform vec4 uCarShine[${LIT_VEHICLES}];
`;

const ROAD_HEAD = /* glsl */ `
uniform sampler2D uWaves;
uniform sampler2D uReflectionDepth;
uniform mat4 uReflectionInverse;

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
vec4 nsrTyres = nsrTracks(vNsrStraight.xz);
// Tyres push the film aside; it closes again within seconds.
nsrPuddle *= 1.0 - 0.55 * nsrTyres.b;
float nsrWet = uWetness * mix(0.3, 1.0, nsrPuddle);
diffuseColor.rgb *= mix(1.0, 0.35, nsrWet);
roughnessFactor = mix(roughnessFactor * uRoadRoughness, 0.1, uWetness * nsrPuddle);
// Rubber is darker and smoother than asphalt, and shows its grain.
diffuseColor.rgb *= 1.0 - nsrTyres.g * (0.5 + 0.3 * nsrNoise(vNsrStraight.xz * 24.0));
roughnessFactor = mix(roughnessFactor, 0.55, 0.5 * nsrTyres.g * (1.0 - uWetness));
`;

/** Headlight pools ahead of each car and red light behind it, on everything outdoors. */
const VEHICLE_LIGHT = /* glsl */ `
{
  vec3 nsrSum = vec3(0.0);
  for (int i = 0; i < ${LIT_VEHICLES}; i++) {
    vec4 place = uCarPlace[i];
    vec4 shine = uCarShine[i];
    vec2 d = vNsrWorld.xz - place.xy;
    if (shine.z + shine.w <= 0.0 || abs(d.x) > 40.0) continue;
    vec2 local = vec2(d.x * place.w - d.y * place.z, d.x * place.z + d.y * place.w);
    float ahead = -local.y - shine.y;
    if (uCarNight > 0.0 && ahead > 0.0 && ahead < 75.0) {
      for (int side = -1; side < 2; side += 2) {
        vec3 to = vec3(float(side) * shine.x * 0.72 - local.x, 0.66 - vNsrWorld.y, ahead);
        float spread = to.x / (ahead + 0.4);
        float drop = to.y / (ahead + 0.4);
        // Low beam: a flat cut-off just under the lamp's height, brightest right below it, wider than it is tall.
        float beam = smoothstep(-0.008, 0.012, drop) * exp(-max(drop, 0.0) * 7.0) * (exp(-spread * spread * 26.0) + 0.22 * exp(-spread * spread * 4.0));
        vec3 l = vec3(to.x * place.w + to.z * place.z, to.y, -to.x * place.z + to.z * place.w);
        float facing = max(dot(normal, normalize(mat3(viewMatrix) * l)), 0.0);
        // The road is lit at a very flat angle. Its grain catches more of that than a perfectly smooth plane would.
        float light = shine.z * beam * pow(facing, 0.55) * mix(20000.0, 3000.0, smoothstep(0.05, 0.6, facing)) / (dot(to, to) + 6.0);
        nsrSum += vec3(1.0, 0.95, 0.86) * uCarNight * light / (1.0 + 0.045 * light) * smoothstep(75.0, 35.0, ahead) * smoothstep(0.0, 1.5, ahead);
      }
    }
    float behind = local.y - shine.y;
    if (behind > -0.4 && behind < 14.0) {
      float across = max(abs(local.x) - shine.x * 0.8, 0.0);
      vec3 l = vec3(0.0, 0.8 - vNsrWorld.y, -behind - 0.2);
      l = vec3(-sign(local.x) * across * place.w + l.z * place.z, l.y, sign(local.x) * across * place.z + l.z * place.w);
      float facing = max(dot(normal, normalize(mat3(viewMatrix) * l)), 0.0);
      nsrSum += vec3(1.0, 0.09, 0.03) * shine.w * facing * 26.0 / (dot(l, l) + 0.6) * smoothstep(14.0, 5.0, behind) * smoothstep(-0.4, 0.3, behind);
    }
  }
  reflectedLight.directDiffuse += nsrSum * BRDF_Lambert(diffuseColor.rgb);
}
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

  // Looking down on it, water mirrors only a few percent. Cars get more, or they would stand on a black hole.
  nsrMirror *= 1.0 + 1.8 * smoothstep(7.0, 2.0, nsrReach);

  float nsrFacing = clamp(dot(nsrView, normalize(vec3(-nsrWater.x, 1.0, -nsrWater.y))), 0.0, 1.0);
  float nsrFresnel = 0.085 + 0.915 * pow(1.0 - nsrFacing, 3.0);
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

/** Towards the sun the fog glows in its colour. */
const SUN_FOG = /* glsl */ `
#ifdef USE_FOG
  float nsrFog = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  float nsrToSun = max(dot(normalize(vNsrWorld - cameraPosition), uSunDirection), 0.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uFogSun, pow(nsrToSun, 5.0)), nsrFog);
#endif
`;

const SUN_CALL = 'getDirectionalLightInfo( directionalLight, directLight );';

export function createSurfaces(
  uniforms: SharedUniforms,
  road: RoadUniforms & StreetUniforms,
  sun: SunSetup,
  sunUniforms: SunUniforms,
): Surfaces {
  const twins = new Map<Material, { build: () => Material; twin: Material | null }>();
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
      twins.set(material, {
        twin: null,
        build: () => {
          const twin = new MeshStandardMaterial().copy(material);
          // Pushes the depth back a little, against surfaces shading themselves.
          Object.assign(twin, { polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4, fog: false });
          twin.onBeforeCompile = (shader) => {
            extension?.patch(shader);
            bendVertex(shader);
            Object.assign(shader.uniforms, road);
            // Cut-outs still count; everything after them is left out, and the compiler drops what it needed.
            shader.fragmentShader =
              FRAGMENT_HEAD + replaceOnce(shader.fragmentShader, 'alphatest_fragment', '$CHUNK\ngl_FragColor = vec4(1.0);\nreturn;');
          };
          twin.customProgramCacheKey = () => `nsr-shadow-${extension?.key ?? ''}`;
          return twin;
        },
      });
      material.onBeforeCompile = (shader) => {
        extension?.patch(shader);
        bendVertex(shader);
        Object.assign(shader.uniforms, road);
        shader.uniforms['uCarNight'] = uniforms.uNight;
        const lit = wet !== 'none';
        let fragment = FRAGMENT_HEAD + (lit ? LIGHT_HEAD : '') + (wet === 'road' ? ROAD_HEAD : '') + shader.fragmentShader;
        const wetCode = wet === 'road' ? ROAD_WET : wet === 'surface' ? SURFACE_WET : '';
        fragment = replaceOnce(fragment, 'roughnessmap_fragment', `$CHUNK\n${wetCode}`);
        fragment = replaceOnce(
          fragment,
          'emissivemap_fragment',
          /* glsl */ `$CHUNK
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            totalEmissiveRadiance *= vColor.rgb;
          #endif
          ${extension?.ownLights ? '' : 'totalEmissiveRadiance *= uEmissiveScale;'}`,
        );
        if (sun.cascades > 0) {
          Object.assign(shader.uniforms, sunUniforms);
          if (!ShaderChunk.lights_fragment_begin.includes(SUN_CALL)) throw new Error('three.js changed its directional lights; surfaces.ts needs an update');
          fragment =
            sunlightGlsl(sun.cascades, sun.taps) +
            replaceOnce(
              fragment,
              'lights_fragment_begin',
              ShaderChunk.lights_fragment_begin.replace(
                SUN_CALL,
                `${SUN_CALL}\ndirectLight.color *= nsrSunlight(vNsrWorld, inverseTransformDirection(normal, viewMatrix));`,
              ),
            );
        }
        if (sun.sunFog) {
          shader.uniforms['uFogSun'] = sun.uFogSun;
          shader.uniforms['uSunDirection'] = sun.uSunDirection;
          fragment = `uniform vec3 uFogSun;\nuniform vec3 uSunDirection;\n${replaceOnce(fragment, 'fog_fragment', SUN_FOG)}`;
        }
        if (lit) fragment = replaceOnce(fragment, 'lights_fragment_end', `$CHUNK\n${VEHICLE_LIGHT}`);
        if (wet === 'road') fragment = replaceOnce(fragment, 'opaque_fragment', `${ROAD_REFLECTION}\n$CHUNK`);
        shader.fragmentShader = fragment;
      };
      material.customProgramCacheKey = () => `nsr-${wet}-${extension?.key ?? ''}${extension?.ownLights ? '-own' : ''}-${sun.cascades}-${sun.sunFog}`;
      return material;
    },

    shadowTwin(material) {
      const entry = twins.get(material);
      if (!entry || material.transparent) return null;
      return (entry.twin ??= entry.build());
    },

    flat(color, options = {}) {
      return bend(new MeshLambertMaterial({ color, flatShading: true, ...options }));
    },
  };
}
