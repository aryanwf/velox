import {
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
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
import { PATH_SAMPLES } from '../core/space';
import { SQUEEZE, TRACK_STEP } from '../core/track';
import type { Placement, SharedUniforms, SurfaceFactory, WetKind } from '../core/types';
import { PUDDLE_TILE } from '../core/wetness';
import { TRACKS_LENGTH, TRACKS_WIDTH } from './tyreTracks';
import { LIT_VEHICLES } from './vehicleLights';
import { WAVE_RANGE } from './waves';

/** Used by the code in this file only, so they are not part of SharedUniforms. */
export interface RoadUniforms {
  /** Sky light along the edges of vehicles; black where the map is bright enough without. */
  readonly uCarRim: IUniform<Color>;
  readonly uWaves: IUniform<Texture | null>;
  readonly uReflectionDepth: IUniform<Texture | null>;
  readonly uReflectionInverse: IUniform<Matrix4>;
  /** Height of the mirror plane as drawn. */
  readonly uMirrorLevel: IUniform<number>;
  /** VehicleLights.place and .shine. */
  readonly uCarPlace: IUniform<Vector4[]>;
  readonly uCarShine: IUniform<Vector4[]>;
  readonly uCarGround: IUniform<Float32Array>;
  /** VehicleLights.head and .glow. */
  readonly uCarHead: IUniform<Color[]>;
  readonly uCarGlow: IUniform<Color[]>;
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

/** Lays a point of the straight street along the track. For any vertex shader; needs uPath and uPathZ. */
export const ROAD_GLSL = /* glsl */ `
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

/** A point of the straight street, as drawn. */
vec3 nsrPlaced(vec3 p) {
  NsrRoad r = nsrRoad(p.z);
  float x = nsrOffset(p.x, r.curvature);
  vec2 at = r.at + x * vec2(r.turn.y, r.turn.x);
  return vec3(at.x, p.y + r.height - r.tilt * clamp(p.x, -r.edge, r.edge), at.y);
}

vec3 nsrTurned(vec3 v, vec2 turn) {
  return vec3(v.x * turn.y - v.z * turn.x, v.y, v.x * turn.x + v.z * turn.y);
}
`;

const VERTEX_HEAD = /* glsl */ `
varying vec3 vNsrStraight;
varying vec3 vNsrWorld;
varying vec2 vNsrTurn;
${ROAD_GLSL}`;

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
/** Tells the road shader how far this part of the road leans out of the mirror plane. */
const VERTEX_LEAN = /* glsl */ `
vNsrLean = length(nsrSlope);
`;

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

/** Direction on the straight street to direction as drawn. */
vec3 nsrAlongRoad(vec3 v) {
  return vec3(v.x * vNsrTurn.y - v.z * vNsrTurn.x, v.y, v.x * vNsrTurn.x + v.z * vNsrTurn.y);
}
/** Direction as drawn, such as towards the camera, to direction on the straight street. */
vec3 nsrStraighten(vec3 v) {
  return vec3(v.x * vNsrTurn.y + v.z * vNsrTurn.x, v.y, v.z * vNsrTurn.y - v.x * vNsrTurn.x);
}

/** Tyre tracks at a place on the straight street: depth pressed into snow, place across the tyre, rubber, water pushed aside. */
vec4 nsrTracks(vec2 straight) {
  // Further ahead the texture already shows the road behind the player.
  float seen = smoothstep(82.0, 60.0, cameraPosition.z - vNsrWorld.z) * step(abs(straight.x), ${(TRACKS_WIDTH / 2).toFixed(1)});
  if (seen <= 0.0) return vec4(0.0);
  return texture2D(uTyreTracks, vec2(straight.x / ${TRACKS_WIDTH.toFixed(1)} + 0.5, -straight.y / ${TRACKS_LENGTH.toFixed(1)})) * vec4(seen, 1.0, seen, seen);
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
uniform vec3 uCarRim;
uniform float uCarNight;
uniform vec4 uCarPlace[${LIT_VEHICLES}];
uniform vec4 uCarShine[${LIT_VEHICLES}];
uniform float uCarGround[${LIT_VEHICLES}];
uniform vec3 uCarHead[${LIT_VEHICLES}];
uniform vec3 uCarGlow[${LIT_VEHICLES}];
`;

const ROAD_HEAD = /* glsl */ `
varying float vNsrLean;
uniform float uMirrorLevel;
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
nsrPuddle *= 1.0 - 0.55 * nsrTyres.a;
// In full sun dry asphalt is a mid grey. Made for lamplight, it would come out nearly white.
diffuseColor.rgb *= mix(0.48, 1.0, max(uWetness, uCarNight));
float nsrWet = uWetness * mix(0.3, 1.0, nsrPuddle);
diffuseColor.rgb *= mix(1.0, 0.35, nsrWet);
roughnessFactor = mix(roughnessFactor * uRoadRoughness, 0.1, uWetness * nsrPuddle);
// Rubber is darker and smoother than asphalt, and shows its grain.
diffuseColor.rgb *= 1.0 - nsrTyres.b * (0.74 + 0.2 * nsrNoise(vNsrStraight.xz * 24.0));
roughnessFactor = mix(roughnessFactor, 0.55, 0.5 * nsrTyres.b * (1.0 - uWetness));
`;

/** Headlight pools ahead of each car, red light behind it and underglow around it, on everything outdoors. */
const VEHICLE_LIGHT = /* glsl */ `
{
  vec3 nsrSum = vec3(0.0);
  vec3 nsrPool = vec3(0.0);
  for (int i = 0; i < ${LIT_VEHICLES}; i++) {
    vec4 place = uCarPlace[i];
    vec4 shine = uCarShine[i];
    vec2 d = vNsrWorld.xz - place.xy;
    if (shine.z + shine.w <= 0.0 || abs(d.x) > 40.0) continue;
    vec2 local = vec2(d.x * place.w - d.y * place.z, d.x * place.z + d.y * place.w);
    vec3 glow = uCarGlow[i];
    if (dot(glow, glow) > 0.0) {
      // A soft pool under and just around the car, on what lies on the road.
      vec2 beyond = max(abs(local) - (shine.xy - vec2(0.25, 0.35)), 0.0);
      nsrPool += glow * exp(-dot(beyond, beyond) * 3.5) * smoothstep(0.35, 0.08, vNsrWorld.y - uCarGround[i]);
    }
    float ahead = -local.y - shine.y;
    if (uCarNight > 0.0 && ahead > 0.0 && ahead < 75.0) {
      for (int side = -1; side < 2; side += 2) {
        vec3 to = vec3(float(side) * shine.x * 0.72 - local.x, 0.66 - vNsrWorld.y + uCarGround[i], ahead);
        float spread = to.x / (ahead + 0.4);
        float drop = to.y / (ahead + 0.4);
        // Low beam: a flat cut-off just under the lamp's height, brightest right below it, wider than it is tall.
        float beam = smoothstep(-0.008, 0.012, drop) * exp(-max(drop, 0.0) * 7.0) * (exp(-spread * spread * 26.0) + 0.22 * exp(-spread * spread * 4.0));
        vec3 l = vec3(to.x * place.w + to.z * place.z, to.y, -to.x * place.z + to.z * place.w);
        float facing = max(dot(normal, normalize(mat3(viewMatrix) * l)), 0.0);
        // The road is lit at a very flat angle. Its grain catches more of that than a perfectly smooth plane would.
        float light = shine.z * beam * pow(facing, 0.55) * mix(20000.0, 250.0, smoothstep(0.05, 0.5, facing)) / (dot(to, to) + 6.0);
        nsrSum += uCarHead[i] * uCarNight * light / (1.0 + 0.055 * light) * smoothstep(75.0, 35.0, ahead) * smoothstep(0.0, 1.5, ahead);
      }
    }
    float behind = local.y - shine.y;
    // Tail lamps reach a few metres, brake lights further.
    float reach = 4.5 + 6.5 * shine.w;
    if (behind > 0.0 && behind < reach) {
      float across = max(abs(local.x) - shine.x * 0.8, 0.0);
      vec3 l = vec3(0.0, 0.8 - vNsrWorld.y + uCarGround[i], -behind);
      l = vec3(-sign(local.x) * across * place.w + l.z * place.z, l.y, sign(local.x) * across * place.z + l.z * place.w);
      float facing = max(dot(normal, normalize(mat3(viewMatrix) * l)), 0.0);
      // The lamps look backwards: nothing straight below or beside them, so the light starts softly at the bumper.
      float r2 = dot(l, l) + across * across * 0.5;
      float lobe = behind * behind / r2;
      nsrSum += vec3(1.0, 0.09, 0.03) * shine.w * facing * lobe * 60.0 / (r2 + 0.6) * smoothstep(reach, reach * 0.3, behind);
    }
  }
  reflectedLight.directDiffuse += nsrSum * BRDF_Lambert(diffuseColor.rgb);
  // Partly regardless of the surface: black asphalt would show almost nothing of it. Weak by day.
  reflectedLight.directDiffuse += nsrPool * (0.28 + 1.6 * diffuseColor.rgb) * mix(0.3, 1.0, uCarNight);
}
`;
/**
 * The view ray is reflected off the actual water slope and followed as far as the mirrored object is away,
 * so reflections stay sharp at the contact point and stretch into vertical streaks for tall, distant lights.
 */
const ROAD_REFLECTION = /* glsl */ `
// The mirror is one level plane. Where the road leans or lies above or below it, the image would be of the wrong place.
float nsrHold = uReflectionStrength * (1.0 - smoothstep(0.003, 0.015, vNsrLean)) * (1.0 - smoothstep(0.03, 0.12, abs(vNsrWorld.y - uMirrorLevel)));
if (nsrHold > 0.0) {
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
  outgoingLight -= totalSpecular * nsrHold;
  outgoingLight = mix(outgoingLight, nsrMirror, nsrFresnel * mix(nsrWet, uWetness, 0.6 * nsrFresnel) * nsrHold);
}
`;
/** Sky light that grazes the paint of vehicles, so that a dark car still has a shape on a dark road. */
const VEHICLE_RIM = /* glsl */ `
{
  float nsrUp = (vec4(normal, 0.0) * viewMatrix).y;
  float nsrEdge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += uCarRim * (0.12 + nsrEdge) * smoothstep(-0.4, 0.7, nsrUp);
}
`;
const SURFACE_WET_COLOR = 'diffuseColor.rgb *= mix(1.0, 0.75, uWetness);';
const SURFACE_WET = /* glsl */ `
${SURFACE_WET_COLOR}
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

export function createSurfaces(uniforms: SharedUniforms, road: RoadUniforms & StreetUniforms): SurfaceFactory {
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
        shader.uniforms['uCarNight'] = uniforms.uNight;
        const lit = wet !== 'none';
        if (wet === 'road') {
          shader.vertexShader = `varying float vNsrLean;\n${shader.vertexShader.replace('vNsrWorld = nsrWorld.xyz;', (code) => code + VERTEX_LEAN)}`;
        }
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
          ${extension?.ownLights ? '' : 'totalEmissiveRadiance *= uEmissiveScale;'}
          ${placement === 'vehicle' && lit ? VEHICLE_RIM : ''}`,
        );
        if (lit) fragment = replaceOnce(fragment, 'lights_fragment_end', `$CHUNK\n${VEHICLE_LIGHT}`);
        if (wet === 'road') fragment = replaceOnce(fragment, 'opaque_fragment', `${ROAD_REFLECTION}\n$CHUNK`);
        shader.fragmentShader = fragment;
      };
      material.customProgramCacheKey = () => `nsr-${wet}-${placement}-${extension?.key ?? ''}${extension?.ownLights ? '-own' : ''}`;
      return material;
    },

    plain(params, extension, placement = 'road') {
      const material = new MeshLambertMaterial(params);
      material.userData['placement'] = placement;
      material.onBeforeCompile = (shader) => {
        extension?.patch(shader);
        placeVertex(shader, placement);
        shader.fragmentShader = FRAGMENT_HEAD + replaceOnce(shader.fragmentShader, 'emissivemap_fragment', /* glsl */ `$CHUNK
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            totalEmissiveRadiance *= vColor.rgb;
          #endif
          totalEmissiveRadiance *= uEmissiveScale;
          ${SURFACE_WET_COLOR}`);
      };
      material.customProgramCacheKey = () => `nsr-plain-${placement}-${extension?.key ?? ''}`;
      return material;
    },

    flat(color, options = {}, placement = 'road') {
      return bend(new MeshLambertMaterial({ color, flatShading: true, ...options }), placement);
    },
  };
}
