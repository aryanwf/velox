import { COCKPIT_HEAD, COCKPIT_MIRRORS, COCKPIT_VERTEX_HEAD, cockpitPaint, cockpitUniforms, cockpitVertex, type CockpitUniforms } from './cockpit';
import { Color, DoubleSide, Matrix4, Vector2, Vector3, Vector4, type IUniform, type MeshStandardMaterial, type Texture } from 'three';
import type { GameContext, SurfaceExtension } from '../core/types';
import { DENTS } from './damage';
import { LOOSEST } from './looseParts';
import { FACTORY_GLASS, FACTORY_INTERIOR, LIVERIES, type PaintFinish, type SpoilerFinish, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { shadeOf } from './spoilerFits';

/** Same order as ZONES in tools/blender/carlib.py, which ends before 'black': the second UV set holds the index. */
export const ZONES = [
  'primary', 'secondary', 'accent', 'trim', 'metal', 'steel', 'rubber', 'rust',
  'tail', 'amber', 'glow', 'head', 'screen', 'interior', 'plate', 'copper',
  'glass', 'caliper', 'disc', 'reverse', 'rim', 'leather', 'belt', 'accent2', 'mirror',
  'black', 'carbon',
] as const;
type Zone = (typeof ZONES)[number];
const FIRST_LIGHT = ZONES.indexOf('tail');
export const BLACK_ZONE = ZONES.indexOf('black');
/** Not a zone of paint: the vertex shader turns it into the one of the chosen spoiler finish. */
export const SPOILER_ZONE = 31;
/**
 * The same without metallic flakes, for a small flat plate seen head-on, where they look like sandpaper. Marked by a
 * quarter step, which the shader carries on behind the zone.
 */
export const PLATE_ZONE = SPOILER_ZONE + 0.25;
const FINISH_ZONE: Readonly<Record<SpoilerFinish, number>> = { body: ZONES.indexOf('primary'), black: BLACK_ZONE, carbon: ZONES.indexOf('carbon') };
export const spoilerZone = (config: VehicleConfig): number => FINISH_ZONE[config.spoilerFinish];
/** The same for the parts of the body kit, which have a finish of their own. */
export const KIT_ZONE = 30;
export const kitZone = (config: VehicleConfig): number => FINISH_ZONE[config.kitFinish];

/**
 * Where the cabin's lining reaches past the glass into the open, per car, in its own metres: the front edge of the dash
 * top ahead of `front`, and the low ends behind `rear`, inside the wheel arches. The h7 also has a strip on its rear deck,
 * above `deck`. Those, and the far and hollow sides of the dash, which show through the gap under the windscreen, stay as
 * sold whatever the cabin is painted.
 */
export const CABIN_ENDS: Readonly<Record<VehicleModelId, readonly [front: number, rear: number, deck: number]>> = {
  h7: [-0.8, 0.715, 0.785],
  hatch: [-0.58, 0.8, 9],
  muscle: [-0.47, 0.8, 9],
  rally: [-0.6, 0.8, 9],
  gt: [-0.43, 0.8, 9],
  hyper: [-0.63, 9, 9],
};
const linear = (hex: string): string => `vec3(${new Color(hex).toArray().map((v) => v.toFixed(5)).join(', ')})`;

/** roughness, metalness, clearcoat, flake */
const FINISH: Record<PaintFinish, [number, number, number, number]> = {
  satin: [0.42, 0, 0.45, 0],
  gloss: [0.3, 0, 1, 0],
  metallic: [0.38, 0.55, 1, 1],
  pearl: [0.32, 0.2, 1, 0.5],
  matte: [0.8, 0, 0.03, 0],
};

const FIXED: Partial<Record<Zone, [color: number, ...surface: [number, number, number, number]]>> = {
  metal: [0x35383b, 0.45, 0.85, 0, 0],
  steel: [0x5e5f5e, 0.36, 1, 0, 0],
  rubber: [0x232527, 0.62, 0, 0.12, 0],
  rust: [0x5a2c14, 0.9, 0.2, 0, 0],
  interior: [0x1c1a18, 0.8, 0, 0, 0],
  plate: [0xb4bba8, 0.5, 0, 0.2, 0],
  copper: [0x6e1712, 0.5, 0, 0.3, 0],
  amber: [0xff8a1a, 0.4, 0, 0, 0],
  head: [0xe6f1ff, 0.4, 0, 0, 0],
  screen: [0x3fc6d8, 0.4, 0, 0, 0],
  caliper: [0xc01a10, 0.35, 0, 0.8, 0],
  disc: [0x9a9792, 0.36, 0.55, 0.3, 0],
  reverse: [0xdfe6ea, 0.3, 0, 0.6, 0],
  rim: [0x74787d, 0.34, 0.75, 0.6, 0],
  leather: [0x17161a, 0.62, 0, 0, 0],
  belt: [0xa01414, 0.75, 0, 0, 0],
  mirror: [0xc4ccd4, 0.04, 1, 0, 0],
  black: [0x0a0b0c, 0.3, 0, 1, 0],
  carbon: [0x1a1d21, 0.3, 0.2, 1, 0],
};
/** The muscle coupe wears its mirror zone as chrome: bumpers, arch lips and exhausts. */
const CHROME = [0xd2d8dc, 0.07, 1, 0, 0] as const;

type Surface = [roughness: number, metalness: number, clearcoat: number, flake: number];
const zoneColor = new Color();

export const liveryIndex = (config: VehicleConfig): number => LIVERIES.indexOf(config.livery);

/** Whether the glass has a film of the owner's choice, which then shows in what it mirrors. */
export const tinted = (config: VehicleConfig): number => (config.glass === FACTORY_GLASS ? 0 : 1);

/** Calls back with the colour and surface of every zone of a car. The colour object is reused. */
export function paintZones(config: VehicleConfig, set: (zone: number, color: Color, surface: Surface) => void): void {
  ZONES.forEach((zone, i) => {
    const fixed = zone === 'mirror' && config.model === 'muscle' ? CHROME : FIXED[zone];
    let surface: Surface = fixed ? [fixed[1], fixed[2], fixed[3], fixed[4]] : [0.5, 0, 0, 0];
    zoneColor.set(fixed?.[0] ?? 0x808080);
    if (zone === 'primary' || zone === 'secondary' || zone === 'accent' || zone === 'trim') {
      zoneColor.set(config.paint[zone].color);
      surface = FINISH[config.paint[zone].finish];
    } else if (zone === 'rim' && config.wheelPaint.rim) {
      zoneColor.set(config.wheelPaint.rim.color);
      surface = FINISH[config.wheelPaint.rim.finish];
    } else if (zone === 'caliper' && config.wheelPaint.caliper) zoneColor.set(config.wheelPaint.caliper);
    else if (zone === 'tail') zoneColor.set(config.lights);
    else if (zone === 'glow') zoneColor.set(config.glow);
    else if (zone === 'head') zoneColor.set(config.head);
    else if (zone === 'interior') zoneColor.set(config.interior.dash);
    else if (zone === 'leather' || zone === 'belt') zoneColor.set(config.interior[zone]);
    else if (zone === 'accent2') zoneColor.set(config.paint.primary.color);
    set(i, zoneColor, surface);
  });
}

const H7_TAIL = new Vector4(0.81, 0.73, 2.18, 0.46);

export interface HeroUniforms extends CockpitUniforms {
  readonly uZoneColor: IUniform<Color[]>;
  readonly uZoneSurface: IUniform<Vector4[]>;
  /** Brightness of tail, amber, glow, head and screen, and of the reversing lamps. */
  readonly uZoneLight: IUniform<number[]>;
  readonly uWear: IUniform<number>;
  /** PlayerState.hits, and the shape of the car as damage.ts wants it. */
  readonly uHits: IUniform<number[]>;
  readonly uDentBox: IUniform<Vector4>;
  readonly uDentMore: IUniform<Vector2>;
  /** 0 cold .. 1 glowing discs. */
  readonly uBrakeHeat: IUniform<number>;
  /** 0 clean .. 1 caked with snow. */
  readonly uSnow: IUniform<number>;
  /** 1 while the glass wears a film, see tinted(). */
  readonly uTinted: IUniform<number>;
  readonly uStudio: IUniform<number>;
  /** Half width, height and place along the car of its light bar, for the glow on the panels around it. */
  readonly uTail: IUniform<Vector4>;
  readonly uCabin: IUniform<Vector3>;
  /** World to car, so that turning wheels are lit and dirtied by where they are on the car. */
  readonly uCarInverse: IUniform<Matrix4>;
  readonly uLivery: IUniform<number>;
  /** See spoilerZone() and kitZone(). */
  readonly uSpoilerZone: IUniform<number>;
  readonly uKitZone: IUniform<number>;
  /** See shadeOf(). */
  readonly uShade: IUniform<Vector4>;
  readonly uDecals: IUniform<Texture | null>;
}

/** What damage.ts asks for, from the player's uniforms. Rivals read it from the fleet texture instead. */
const DENT_PLAYER = /* glsl */ `
uniform float uHits[6];
uniform vec4 uDentBox;
uniform vec2 uDentMore;
vec4 dentBox() { return uDentBox; }
vec2 dentMore() { return uDentMore; }
float dentHit(int i) { return uHits[i]; }
`;
const IN_CABIN = (['interior', 'leather', 'belt', 'screen'] as const).map((zone) => `zone == ${ZONES.indexOf(zone)}`).join(' || ');

const VERTEX_HEAD = /* glsl */ `${DENT_PLAYER}${DENTS}
attribute vec2 uv1;
attribute vec2 uv2;
uniform mat4 uCarInverse;
uniform float uSpoilerZone;
uniform float uKitZone;
uniform vec4 uShade;
varying float vZone;
varying vec3 vMasks;
varying vec2 vPart;
varying vec3 vCar;
varying vec3 vPlace;
varying vec3 vCarNormal;
varying vec3 vStreetNormal;
`;

const VERTEX_BODY = /* glsl */ `#include <begin_vertex>
vZone = uv1.x * 32.0;
// The zones of the parts built in code, half a step in: int() of one that came out a hair low is the zone before.
if (vZone > ${BLACK_ZONE - 0.5}) vZone = (vZone > ${SPOILER_ZONE - 0.5} ? uSpoilerZone + 0.25 * step(${(SPOILER_ZONE + 0.1).toFixed(1)}, vZone) : vZone > ${KIT_ZONE - 0.5} ? uKitZone : vZone) + 0.5;
// Occlusion, worn edges, dirt in seams: computed per vertex by vertex_masks() in carlib.py.
vMasks = vec3(uv2.x, 1.0 - uv2.y, 1.0 - uv1.y);
// The models have the shade and grime under their own spoiler baked into the deck. They go when it does.
if (vZone < 1.5 && uv2.x < 0.6 * uShade.w && abs(position.x) < uShade.x && position.z > uShade.y && position.y > uShade.z && normal.y > 0.5) {
  vMasks = vec3(uShade.w, vMasks.y, 0.0);
}
vPart = uv;
vCar = position;
vPlace = (uCarInverse * modelMatrix * vec4(position, 1.0)).xyz;
vCarNormal = normal;
vStreetNormal = mat3(modelMatrix) * normal;
// Wheels, brakes and the steering wheel have an origin of their own, and stay as they are. A loose bumper moves less.
if (dentMore().y > 0.0 && distance(vPlace, position) < ${LOOSEST.toFixed(2)}) {
  int zone = int(vZone);
  transformed += dentMove(position, dentFold(position).x, ${IN_CABIN} ? 1.0 : 0.0);
}
`;

/** Diffuse light from the softboxes in garage.ts at a point given from the turntable. */
export const ROOM_LIGHT = /* glsl */ `
vec3 roomLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.10, 0.105, 0.11) * (0.75 + 0.25 * n.y);
  for (int i = 0; i < 4; i++) {
    bool low = i > 1;
    float side = i % 2 == 0 ? -1.0 : 1.0;
    vec3 lamp = vec3(side * (low ? 7.5 : 2.6), low ? 2.2 : 4.1, clamp(p.z, -3.5, 3.5));
    vec3 d = lamp - p;
    float l2 = dot(d, d) + 0.6;
    sum += (low ? vec3(0.82, 0.92, 1.0) * 13.0 : vec3(1.0, 0.95, 0.87) * 15.0) * max(dot(n, d) / sqrt(l2) * 0.85 + 0.15, 0.0) / l2;
  }
  for (int i = 0; i < 2; i++) {
    vec3 d = vec3(clamp(p.x, -2.0, 2.0), 3.4, i == 0 ? -6.0 : 6.0) - p;
    float l2 = dot(d, d) + 0.6;
    sum += vec3(1.0, 0.95, 0.87) * 13.0 * max(dot(n, d) / sqrt(l2) * 0.85 + 0.15, 0.0) / l2;
  }
  return sum;
}
`;

/**
 * There is no environment map: the street is known, so reflections of its lamps, signs and glow are computed.
 * The lamp rows slide over the paint as the car drives. Shared with the glass.
 */
export const STREET_REFLECTION = /* glsl */ `
/** The softboxes of garage.ts, seen from the car. */
vec3 studioReflection(vec3 dir, float rough) {
  float soft_ = 0.05 + rough * 0.9;
  vec3 seen = mix(vec3(0.035, 0.036, 0.038), vec3(0.13, 0.14, 0.15), smoothstep(-0.3, 0.9, dir.y));
  if (dir.y > 0.01) {
    vec2 hit = dir.xz * (3.4 / dir.y);
    float edge = soft_ * 2.6;
    float side = smoothstep(0.55 + edge, 0.55 - edge * 0.3, abs(abs(hit.x) - 2.6)) * smoothstep(3.5 + edge, 3.5 - edge, abs(hit.y));
    float ends = smoothstep(0.25 + edge, 0.25 - edge * 0.2, abs(abs(hit.y) - 4.5)) * smoothstep(2.0 + edge, 2.0 - edge, abs(hit.x));
    seen += vec3(1.0, 0.95, 0.87) * (side * 11.0 + ends * 7.0) / (1.0 + rough * 2.0);
  }
  // Two long, low boxes beside the car: they draw one clean line along the flanks.
  if (abs(dir.x) > 0.02) {
    vec2 hit = vec2(dir.y, dir.z) * (6.4 / abs(dir.x)) + vec2(0.6, 0.0);
    float edge = soft_ * 3.0;
    float box = smoothstep(0.42 + edge, 0.42 - edge * 0.4, abs(hit.x - 2.3)) * smoothstep(5.0 + edge, 5.0 - edge, abs(hit.y));
    seen += vec3(0.86, 0.94, 1.0) * box * 8.0 / (1.0 + rough * 2.0);
  }
  // Cool strip along the walls.
  seen += vec3(0.35, 0.75, 1.0) * 0.35 * exp(-pow((dir.y - 0.05) / (0.02 + rough * 0.3), 2.0)) / (1.0 + rough * 5.0);
  return seen;
}

vec3 streetReflection(vec3 from, vec3 dir, float rough, float night) {
  if (uStudio > 0.5) return studioReflection(dir, rough);
  float blur = 0.03 + rough;
  float up = dir.y;
  vec3 day = mix(vec3(0.30, 0.34, 0.38), vec3(0.42, 0.54, 0.68), smoothstep(-0.05, 0.7, up));
  day *= mix(0.5, 1.0, smoothstep(0.0, 0.5, up + 0.6 * abs(dir.z)));
  day = mix(day, vec3(0.08, 0.085, 0.09), smoothstep(0.05, -0.15, up));
  vec3 dark = mix(vec3(0.030, 0.028, 0.024), vec3(0.018, 0.028, 0.036), smoothstep(0.0, 0.8, up));
  dark *= smoothstep(-0.4, 0.05, up);
  // Haze lit by the whole street, ahead and a little behind.
  float ahead = max(-dir.z, 0.35 * dir.z);
  dark += vec3(1.0, 0.72, 0.42) * 0.75 * exp(-pow(up / (0.20 + blur * 0.5), 2.0)) * pow(max(ahead, 0.0), 3.0);
  // Bar lamps over the kerbs, one pair every 32 m.
  if (up > 0.02) {
    float t = (8.4 - from.y) / up;
    vec2 hit = from.xz + dir.xz * t;
    float w = 0.5 + blur * t * 0.45;
    float along = abs(mod(hit.y, 32.0) - 16.0);
    float across = abs(abs(hit.x) - 5.0);
    float lamp = smoothstep(0.5 + w, 0.1, along) * smoothstep(1.4 + w, 0.4, across);
    dark += vec3(1.0, 0.86, 0.58) * lamp * 2.2 / (1.0 + w * 1.8) * exp(-t * 0.012);
  }
  // Signs and windows on the walls.
  if (abs(dir.x) > 0.02) {
    float t = (sign(dir.x) * 10.0 - from.x) / dir.x;
    vec3 hit = from + dir * t;
    vec2 cell = vec2(floor(hit.z / 8.0), floor(hit.y / 7.0));
    float pick = nsrHash(vec2(mod(cell.x, 128.0) + sign(dir.x) * 31.0 + 200.0, cell.y + 7.0));
    vec2 q = abs(vec2(fract(hit.z / 8.0), fract(hit.y / 7.0)) - 0.5);
    float soft = 0.04 + blur * 0.4;
    float sign_ = smoothstep(0.13 + soft, 0.10 - soft * 0.5, q.x) * smoothstep(0.38 + soft, 0.34 - soft * 0.5, q.y);
    sign_ *= step(0.0, hit.y) * step(hit.y, 21.0) * step(0.45, pick) * exp(-t * 0.02);
    vec3 tint = pick > 0.9 ? vec3(0.2, 0.75, 1.0) : pick > 0.82 ? vec3(1.0, 0.2, 0.1) : vec3(1.0, 0.8, 0.52);
    dark += tint * sign_ * 1.3 / (1.0 + blur * 3.0);
  }
  // Where the road's mirror image shows the real street, use that.
  vec4 seen = nsrStreet(dir, rough);
  return mix(mix(day, dark, night), seen.rgb, seen.a);
}
`;

const FRAGMENT_HEAD = /* glsl */ `${DENT_PLAYER}${DENTS}
varying float vZone;
varying vec3 vMasks;
varying vec2 vPart;
varying vec3 vCar;
varying vec3 vPlace;
varying vec3 vCarNormal;
varying vec3 vStreetNormal;
uniform vec3 uZoneColor[${ZONES.length}];
uniform vec4 uZoneSurface[${ZONES.length}];
uniform float uZoneLight[6];
uniform float uBrakeHeat;
uniform float uSnow;
uniform float uStudio;
uniform vec4 uTail;
uniform vec3 uCabin;
uniform float uWear;
uniform float uLivery;
uniform float uNight;
uniform float uRain;
uniform sampler2D uDecals;

float carNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = i.xy + i.z * vec2(37.0, 17.0) + 300.0;
  vec2 b = a + vec2(37.0, 17.0);
  float lo = mix(mix(nsrHash(a), nsrHash(a + vec2(1, 0)), f.x), mix(nsrHash(a + vec2(0, 1)), nsrHash(a + vec2(1, 1)), f.x), f.y);
  float hi = mix(mix(nsrHash(b), nsrHash(b + vec2(1, 0)), f.x), mix(nsrHash(b + vec2(0, 1)), nsrHash(b + vec2(1, 1)), f.x), f.y);
  return mix(lo, hi, f.z);
}
/** Colour of metal from cold (0) to orange (1). */
vec3 heatGlow(float heat) {
  return vec3(3.4, 0.75, 0.10) * heat * heat * vec3(1.0, heat, heat * heat);
}
float carFbm(vec3 p) {
  return carNoise(p) * 0.55 + carNoise(p * 2.3 + 11.0) * 0.28 + carNoise(p * 5.1 + 31.0) * 0.17;
}
/** Thin lines that start and stop, along a slanted direction. */
float carScratch(vec2 p, float amount) {
  float line = abs(carNoise(vec3(p.x * 5.0 + p.y * 1.3, p.y * 85.0 - p.x * 22.0, 3.0)) - 0.5);
  float where = carNoise(vec3(p * 5.0, 8.0));
  return smoothstep(0.022, 0.004, line) * smoothstep(1.0 - amount, 1.12 - amount, where);
}
${ROOM_LIGHT}
${STREET_REFLECTION}
`;

const FRAGMENT_PAINT = (decal: boolean) => /* glsl */ `#include <color_fragment>
int zone = int(vZone);
bool painted = zone < 4;
vec4 carSurface = uZoneSurface[zone];
vec3 carBase = uZoneColor[zone];
if ((zone == ${ZONES.indexOf('interior')} || zone == ${ZONES.indexOf('leather')}) && ((vPlace.z < uCabin.x && vPlace.y > 0.45) || (vPlace.z > uCabin.y && (vPlace.y < 0.62 || vPlace.y > uCabin.z)) || (vPlace.z < 0.0 && (vCarNormal.z < -0.7 || !gl_FrontFacing)))) {
  carBase = zone == ${ZONES.indexOf('interior')} ? ${linear(FACTORY_INTERIOR.dash)} : ${linear(FACTORY_INTERIOR.leather)};
}
vec3 carGlow = vec3(0.0);
vec3 masks = ${decal ? 'vec3(1.0, 0.0, 0.0)' : 'clamp(vMasks, 0.0, 1.0)'};
bool bent = dentMore().y > 0.0 && distance(vCar, vPlace) < ${LOOSEST.toFixed(2)};
float carHurt = 0.0;
vec2 carFold = vec2(0.5, 0.0);
if (bent) {
  carHurt = dentHurt(vCar);
  carFold = dentFold(vCar);
}
float carWear = min(1.0, uWear + 0.12 * carHurt);
float big = carFbm(vCar * 2.6);
float fine = carFbm(vCar * 19.0);
if (zone >= ${FIRST_LIGHT} && zone < ${FIRST_LIGHT + 5}) {
  // Bright light sources burn towards white in the middle.
  carGlow = mix(carBase, zone == 8 ? vec3(1.0, 0.42, 0.10) : vec3(1.0), zone == 10 ? 0.38 : zone == 8 ? 0.10 : 0.0) * uZoneLight[zone - ${FIRST_LIGHT}];
  carBase *= 0.25;
}
if (zone == ${ZONES.indexOf('reverse')}) carGlow = carBase * uZoneLight[5];
if (bent && (zone == 8 || zone == 9 || zone == 11 || zone == ${ZONES.indexOf('reverse')})) carGlow *= 1.0 - 0.985 * dentLamp(vCar);
// Hot discs: dull red first, then orange. Hottest where the pads run.
if (zone == ${ZONES.indexOf('disc')}) carGlow = heatGlow(uBrakeHeat * smoothstep(0.08, 0.13, length(vCar.yz)));
${decal ? /* glsl */ `
vec4 ink = texture2D(uDecals, vPart);
carBase = ink.rgb;
diffuseColor.a = ink.a * (1.0 - smoothstep(0.66, 0.76, fine + 0.06 * big + (carWear - 0.6) * 0.45) * 0.85);
painted = true;` : /* glsl */ `
if (zone < 2) {
  float deck = abs(vCar.x);
  if (uLivery == ${LIVERIES.indexOf('band')}.0) {
    // One band beside the middle, from the nose over the roof to the tail.
    float over = max(step(0.35, vCarNormal.y), step(uTail.z - 0.12, vCar.z) * step(uTail.y - 0.2, vCar.y)) * step(0.5, vCar.y);
    carBase = mix(carBase, uZoneColor[2], smoothstep(0.004, 0.0, abs(vCar.x - 0.32) - 0.105) * over);
  } else if (uLivery == ${LIVERIES.indexOf('stripes')}.0) {
    // Over hood, roof and deck, and down over the edge above the tail lamps.
    float over = max(step(0.35, vCarNormal.y) * step(0.5, vCar.y), step(uTail.z - 0.12, vCar.z) * step(uTail.y, vCar.y));
    float s = smoothstep(0.004, 0.0, abs(deck - 0.17) - 0.08) * over;
    carBase = mix(carBase, uZoneColor[2], s);
  } else if (uLivery == ${LIVERIES.indexOf('splinter')}.0) {
    // Bands swept back from the middle: wide over the haunches, narrow across the nose.
    float p = vCar.z + 0.6 * vCar.y + 0.45 * deck;
    float soft = 0.003;
    vec2 light = smoothstep(vec2(1.46, -1.02) - soft, vec2(1.46, -1.02) + soft, vec2(p)) * (1.0 - smoothstep(vec2(1.95, -0.86) - soft, vec2(1.95, -0.86) + soft, vec2(p)));
    vec3 bright = smoothstep(vec3(1.30, 1.99, -0.82) - soft, vec3(1.30, 1.99, -0.82) + soft, vec3(p)) * (1.0 - smoothstep(vec3(1.42, 2.05, -0.76) - soft, vec3(1.42, 2.05, -0.76) + soft, vec3(p)));
    carBase = mix(carBase, uZoneColor[1], light.x + light.y);
    carBase = mix(carBase, uZoneColor[2], bright.x + bright.y + bright.z);
  }
}`}
vec3 toEye = normalize(cameraPosition - vNsrWorld);
if (zone == ${ZONES.indexOf('carbon')}) {
  // Cloth under lacquer: tows of 8 mm that go over two and under two, evened out before they get smaller than a pixel.
  vec2 cloth = (abs(vCarNormal.y) > 0.5 ? vCar.xz : vec2(vCar.x + vCar.z, vCar.y)) * 125.0;
  vec2 tow = floor(cloth);
  float fine_ = 1.0 - smoothstep(0.35, 0.9, max(fwidth(cloth.x), fwidth(cloth.y)));
  float weave = mix(0.5, step(2.0, mod(tow.x + tow.y, 4.0)), fine_);
  carBase *= 0.4 + 1.5 * weave;
  carSurface.x *= 0.8 + 0.5 * weave;
}
// Rims in the factory's finish have no flakes, so only chosen paint gets here.
if (painted || (zone == ${ZONES.indexOf('rim')} && carSurface.w > 0.0)) {
  // Pearl and metallic: the hue moves with the angle, flakes glint.
  float facing = clamp(dot(normalize(vStreetNormal), toEye), 0.0, 1.0);
  carBase = mix(carBase, carBase.brg * 0.8 + carBase * 0.4, carSurface.w * 0.45 * pow(1.0 - facing, 1.5));
  float flake = nsrHash(floor(vCar.xz * 700.0) + floor(vCar.y * 700.0) + 900.0);
  // They are 1.4 mm wide. From further away a pixel holds many of them, which looks even and not like sand.
  vec3 flakeStep = fwidth(vCar);
  float glint = 1.0 - smoothstep(0.0006, 0.0024, max(flakeStep.x, max(flakeStep.y, flakeStep.z)));
  // Not on a plate of PLATE_ZONE.
  if (abs(fract(vZone) - 0.75) > 0.1) carBase *= 1.0 + carSurface.w * (flake - 0.5) * 0.4 * glint;
}
if (painted) {
  // Sun-bleached and stained in broad patches.
  carBase *= mix(1.0, 0.74 + 0.42 * big, carWear);
  // Edges chip first: undercoat, then metal.
  float chipAt = masks.g * (0.65 + 0.75 * fine) * smoothstep(0.60, 0.74, carNoise(vCar * 3.2 + 20.0)) + 0.16 * smoothstep(0.62, 0.85, big);
  float chip = smoothstep(1.00 - carWear * 0.80, 1.08 - carWear * 0.80, chipAt);
  float spot = smoothstep(0.80 - 0.10 * carWear, 0.84 - 0.10 * carWear, fine) * smoothstep(0.45, 0.7, big) * carWear;
  chip = max(chip, spot);
  // Paint cracks off along the sharpest folds.
  if (bent) chip = max(chip, smoothstep(0.35, 0.85, carHurt) * carFold.y * smoothstep(0.50, 0.62, fine + 0.12 * (big - 0.5)));
  vec2 flat_ = abs(vCarNormal.y) > 0.6 ? vCar.xz : vec2(vCar.z, vCar.y * 1.4);
  float scratch = carScratch(flat_, carWear * 0.42 + carHurt * 0.4) * step(0.02, carWear);
  // What it scraped along has drawn lines down the flank.
  if (bent) scratch = max(scratch, smoothstep(0.3, 0.9, carHurt) * smoothstep(0.60, 0.74, carNoise(vec3(vCar.y * 46.0, vCar.z * 1.7, vCar.x * 3.0))) * smoothstep(0.38, 0.6, big));
  vec3 bare = mix(vec3(0.20, 0.20, 0.19), vec3(0.17, 0.062, 0.022), smoothstep(0.40, 0.62, carNoise(vCar * 34.0)));
  carBase = mix(carBase, zone == 3 ? vec3(0.13) : bare, chip * 0.92);
  carBase = mix(carBase, zone < 2 ? carBase * 0.45 + 0.17 : vec3(0.16), scratch * 0.55);
  // Rust weeps down from chips and rivets.
  float weep = smoothstep(0.60, 0.80, carNoise(vec3(vCar.x * 30.0, vCar.y * 2.5 + vCar.z * 2.0, vCar.z * 6.0))) * smoothstep(0.42, 0.66, big);
  carBase = mix(carBase, carBase * vec3(0.50, 0.30, 0.20), weep * carWear * 0.75);
  carSurface.x = mix(carSurface.x, 0.62, max(chip, scratch * 0.6));
  carSurface.y = mix(carSurface.y, 0.55, chip * 0.6);
  carSurface.z *= 1.0 - max(chip, scratch * 0.7);
}
// Dirt settles in seams, runs down the sides and climbs from the road.
float low = smoothstep(0.62, 0.15, vPlace.y) * (zone == ${ZONES.indexOf('rim')} || zone == ${ZONES.indexOf('disc')} || zone == ${ZONES.indexOf('caliper')} ? 0.45 : 1.0);
float runs = carNoise(vec3(vCar.x * 26.0, vCar.y * 1.6, vCar.z * 26.0)) * (1.0 - abs(vCarNormal.y));
float seam = smoothstep(0.12, 0.55, masks.b);
float dirt = seam * 0.5 + (low * 0.55 + 0.30 * runs * smoothstep(1.05, 0.55, vPlace.y)) * smoothstep(0.30, 0.65, big + 0.25 * fine)
  + 0.42 * smoothstep(0.46, 0.72, big) * (0.5 + 0.8 * fine);
dirt = clamp(dirt * (0.18 + carWear * 0.95), 0.0, 0.92) * (zone >= ${FIRST_LIGHT} && zone < ${FIRST_LIGHT + 5} ? 0.0 : 1.0);
carBase = mix(carBase, vec3(0.030, 0.023, 0.016), dirt);
carSurface.x = mix(carSurface.x, 0.85, dirt * 0.8);
carSurface.z *= 1.0 - dirt;
// Snow thrown up by the wheels: tail, sills and arches first, then whatever faces up.
if (uSnow > 0.0 && zone != ${ZONES.indexOf('interior')} && zone != ${ZONES.indexOf('leather')} && zone != ${ZONES.indexOf('screen')}) {
  float thrown = smoothstep(0.95, 0.25, vPlace.y) * (0.45 + 0.55 * smoothstep(-0.6, 2.0, vPlace.z)) + 0.55 * smoothstep(uTail.z - 0.37, uTail.z - 0.02, vPlace.z);
  float settled = smoothstep(0.55, 0.95, vCarNormal.y) * 0.5;
  // Torn into patches of a hand's width, with crumbs around them; it holds best in corners.
  float patches = carFbm(vCar * 7.0 + 60.0);
  float cake = max(thrown, settled) * 0.82 + 0.7 * (big - 0.5) + 1.5 * (patches - 0.5) + 0.7 * (fine - 0.5) + 0.35 * seam;
  // Lamps melt it, the plate gets wiped, turning tyres throw it off.
  cake -= zone >= ${FIRST_LIGHT} && zone < ${FIRST_LIGHT + 5} ? 0.42 : zone == ${ZONES.indexOf('plate')} ? 0.25 : zone == 6 || zone == ${ZONES.indexOf('rim')} ? 0.30 : 0.0;
  // Packed in the middle, crumbling at the edge, with a film of powder around it. Crumbs fade out before they get smaller than a pixel.
  vec3 crumbStep = fwidth(vCar);
  float crumbs = mix(carNoise(vCar * 75.0), 0.5, smoothstep(0.004, 0.012, max(crumbStep.x, max(crumbStep.y, crumbStep.z))));
  float over = cake - 1.0 + uSnow * 0.95;
  float snow = max(smoothstep(0.0, 0.30, over + 0.28 * (crumbs - 0.5)), 0.55 * smoothstep(-0.40, 0.12, over) * (0.35 + 0.65 * crumbs)) * smoothstep(0.0, 0.08, uSnow);
  carBase = mix(carBase, vec3(0.78, 0.82, 0.88) * (0.86 + 0.2 * fine), snow);
  carSurface = mix(carSurface, vec4(0.92, 0.0, 0.0, 0.0), snow);
  carGlow *= 1.0 - 0.75 * snow;
}
diffuseColor.rgb = carBase;
`;

/** Sheet metal is never flat: shallow oil-canning, plus the folds of the dents that the vertex shader made. */
const FRAGMENT_DENTS = /* glsl */ `#include <normal_fragment_maps>
{
  float height = carNoise(vCar * 4.2) * 0.0005 + carNoise(vCar * 17.0) * 0.0002 * carWear;
  if (bent) height += dot(dentMove(vCar, carFold.x, ${IN_CABIN} ? 1.0 : 0.0), vCarNormal);
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  if (zone < 3 || bent) normal = normalize(abs(det) * normal - slope);
}
`;

const FRAGMENT_ENV = /* glsl */ `#include <aomap_fragment>
{
  float ao = masks.r;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.65);
  // Street lamps are point lights of 300 cd; their real shape comes from streetReflection.
  reflectedLight.directSpecular = min(reflectedLight.directSpecular * mix(1.0, ao, 0.8), vec3(0.16));
  vec3 worldNormal = normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 smoothNormal = normalize(vStreetNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 coatNormal = normalize(mix(worldNormal, smoothNormal, 0.45));
  // Standing drops on anything that faces up.
  float wetTop = uRain * (1.0 - uStudio) * smoothstep(0.25, 0.8, smoothNormal.y);
  if (wetTop > 0.0) {
    vec2 grid = vCar.xz * 62.0;
    vec2 id = floor(grid);
    vec2 off = fract(grid) - 0.5 - 0.5 * (vec2(nsrHash(id + 40.0), nsrHash(id + 90.0)) - 0.5);
    float size = 0.12 + 0.22 * nsrHash(id + 140.0);
    float d = length(off);
    // Fades out before the drops become smaller than a pixel and sparkle.
    wetTop *= smoothstep(0.9, 0.3, max(length(dFdx(grid)), length(dFdy(grid))));
    float drop = smoothstep(size, size * 0.7, d) * step(0.45, nsrHash(id + 190.0));
    coatNormal = normalize(coatNormal + vec3(off.x, 0.0, off.y) * drop * 2.6 * wetTop);
  }
  vec3 mirrored = reflect(-toEye, coatNormal);
  float open_ = ao * ao;
  float coat = max(carSurface.z, uWetness * (1.0 - uStudio) * 0.6 * (1.0 - 0.5 * dirt) * (zone == 6 ? 0.55 : zone == ${ZONES.indexOf('interior')} || zone == ${ZONES.indexOf('leather')} ? 0.0 : 1.0));
  // A worn, satin surface scatters most of the sheen at shallow angles.
  float grazing = pow(1.0 - clamp(dot(coatNormal, toEye), 0.0, 1.0), 5.0) * mix(0.12, 0.8, coat * coat);
  vec3 base = streetReflection(vNsrStraight, reflect(-toEye, worldNormal), roughnessFactor, uNight);
  vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
  reflectedLight.indirectSpecular += base * (f0 + (1.0 - f0) * grazing * (1.0 - roughnessFactor)) * open_ * (1.0 - 0.5 * roughnessFactor);
  vec3 lacquer = streetReflection(vNsrStraight, mirrored, 0.02 + 0.10 * (1.0 - coat), uNight);
  reflectedLight.indirectSpecular += lacquer * coat * (mix(0.05 + 0.16 * uWetness, 0.10, uStudio) + 0.87 * grazing) * open_;
  // Wet rubber catches the street on its shoulders, which keeps the tyres apart from the shade they stand in.
  if (zone == 6) {
    float shoulder = pow(1.0 - abs(dot(smoothNormal, toEye)), 2.0);
    reflectedLight.indirectSpecular += vec3(0.95, 0.86, 0.72) * (0.02 + 0.22 * shoulder) * (0.4 + 0.6 * uWetness) * uNight * (1.0 - uStudio);
  }
  // Light from the street as a whole, so the car never sinks into the dark.
  vec3 around = streetReflection(vNsrStraight, normalize(worldNormal + vec3(0.0, 0.25, 0.0)), 1.0, uNight);
  // Dark paint needs this help and the key below; pale paint would burn out and lose its shape.
  float help = mix(1.0, 0.34, smoothstep(0.12, 0.62, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
  reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * around * ao * mix(help, 1.0, uStudio) * mix(mix(0.10, 0.35, smoothstep(0.15, 0.85, vPlace.y)) * (zone == 6 ? 5.0 : 1.0), 0.25, uStudio);
  // Soft key from above and behind, as if the street behind the camera lit the car.
  float key = pow(clamp(dot(worldNormal, vec3(0.10, 0.93, 0.35)) * 0.72 + 0.28, 0.0, 1.0), 1.7) * smoothstep(-0.35, 0.92, vPlace.y);
  if (uStudio > 0.5) reflectedLight.directDiffuse += diffuseColor.rgb * (1.0 - 0.7 * metalnessFactor) * roomLight(vPlace, worldNormal) * mix(ao, 1.0, 0.15);
  // Spill of the car's own lights on the panels around them.
  // Red falls off within a hand's width of the lamps, so that pale paint stays pale.
  float aside = abs(vPlace.x);
  vec3 toBar = vec3(max(max(aside - uTail.x, uTail.w - aside), 0.0), max(abs(vPlace.y - uTail.y) - 0.03, 0.0), vPlace.z - uTail.z);
  reflectedLight.directDiffuse += diffuseColor.rgb * uZoneColor[8] * uZoneLight[0] * 0.016 * exp(-dot(toBar, toBar) * 260.0) * (bent ? 1.0 - dentLamp(vPlace) : 1.0);
  // What the wet road throws back up: without it tyres and valance are a black hole behind the lamps.
  vec3 bounce = vec3(0.95, 0.80, 0.58) * (0.10 + 0.06 * uWetness) * (0.65 - 0.35 * worldNormal.y) * smoothstep(0.75, 0.05, vPlace.y);
  // The lamps in the road reach only what lies well below them: valance, diffuser, the backs of the tyres.
  bounce += uZoneColor[8] * uZoneLight[0] * 0.012 * smoothstep(uTail.y - 0.22, uTail.y - 0.55, vPlace.y) * (0.6 - 0.4 * worldNormal.y) * smoothstep(uTail.z - 0.9, uTail.z - 0.1, vPlace.z);
  reflectedLight.directDiffuse += diffuseColor.rgb * bounce * mix(0.4, 1.0, ao) * uNight * (1.0 - uStudio);
  // Underglow, if the owner fitted any.
  reflectedLight.directDiffuse += diffuseColor.rgb * uZoneColor[10] * 1.2 * smoothstep(0.45, 0.05, vPlace.y) * (0.6 - 0.4 * worldNormal.y);
  reflectedLight.directDiffuse += diffuseColor.rgb * (1.0 - 0.7 * metalnessFactor) * mix(vec3(0.94, 0.97, 1.0), vec3(1.0, 0.95, 0.84), smoothstep(0.34, 1.0, help)) * key * ao * 0.52 * help * uNight * (1.0 - uStudio);
}
`;

const zoneIndex = (name: Zone): number => ZONES.indexOf(name);

function extension(uniforms: HeroUniforms, decal: boolean): SurfaceExtension {
  // Only the player has a cockpit to look out of; rivals pass no uniforms.
  const cabin = !decal && uniforms.uSeat !== undefined;
  return {
    key: decal ? 'hero-decal' : 'hero-body',
    ownLights: true,
    patch(shader) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = VERTEX_HEAD + (cabin ? COCKPIT_VERTEX_HEAD : '') + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY + (cabin ? cockpitVertex(zoneIndex) : ''));
      shader.fragmentShader =
        FRAGMENT_HEAD + (cabin ? COCKPIT_HEAD : '') +
        shader.fragmentShader
          .replace('#include <color_fragment>', FRAGMENT_PAINT(decal) + (cabin ? cockpitPaint(zoneIndex) : ''))
          .replace('#include <normal_fragment_maps>', FRAGMENT_DENTS)
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nroughnessFactor *= carSurface.x;\nmetalnessFactor = carSurface.y;')
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = carGlow;\n#include <emissivemap_fragment>')
          .replace('#include <aomap_fragment>', FRAGMENT_ENV + (cabin ? COCKPIT_MIRRORS : ''));
    },
  };
}

const FROST_NOISE = /* glsl */ `
float frostNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = i.xy + i.z * vec2(37.0, 17.0) + 300.0;
  vec2 b = a + vec2(37.0, 17.0);
  return mix(
    mix(mix(nsrHash(a), nsrHash(a + vec2(1.0, 0.0)), f.x), mix(nsrHash(a + vec2(0.0, 1.0)), nsrHash(a + 1.0), f.x), f.y),
    mix(mix(nsrHash(b), nsrHash(b + vec2(1.0, 0.0)), f.x), mix(nsrHash(b + vec2(0.0, 1.0)), nsrHash(b + 1.0), f.x), f.y), f.z);
}
`;

/** Snow creeps up the rear window from its foot. `frost` is how much of the pane is covered here. */
const FROST = /* glsl */ `#include <metalnessmap_fragment>
float frost = 0.0;
if (uSnow > 0.0 && vStreetNormal.z > 0.15) {
  float foot = uTail.y + 0.16;
  float crumbs = frostNoise(vPlace * 9.0) * 0.6 + frostNoise(vPlace * 31.0) * 0.4;
  frost = smoothstep(0.0, 0.16, uSnow * 0.34 - (vPlace.y - foot) - 0.06 * abs(vPlace.x) + 0.26 * (crumbs - 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.82, 0.88), frost);
  roughnessFactor = mix(roughnessFactor, 0.92, frost);
}`;

const glassExtension = ({ uStudio, uTinted, uSnow, uTail, uHits, uDentBox, uDentMore }: Pick<HeroUniforms, 'uStudio'> & Partial<HeroUniforms>): SurfaceExtension => ({
  key: 'hero-glass',
  patch(shader) {
    shader.uniforms['uStudio'] = uStudio;
    // Rivals have all of these in their fleet texture.
    if (uSnow) Object.assign(shader.uniforms, { uTinted, uSnow, uTail, uHits, uDentBox, uDentMore });
    shader.vertexShader =
      `varying vec3 vPlace;\nattribute vec2 uv1;\nvarying float vZone;\nvarying vec3 vStreetNormal;\n${DENT_PLAYER}${DENTS}` +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;\nvZone = uv1.x * 32.0;\nvStreetNormal = mat3(modelMatrix) * normal;\nif (dentMore().y > 0.0) transformed += dentMove(position, dentFold(position).x, 0.0);');
    // FRAGMENT_HEAD of surfaces.ts comes first and declares nsrHash.
    shader.fragmentShader =
      `${DENT_PLAYER}${DENTS}varying float vZone;\nvarying vec3 vPlace;\nvarying vec3 vStreetNormal;\nuniform float uNight;\nuniform float uStudio;\nuniform float uTinted;\nuniform float uSnow;\nuniform vec4 uTail;\n${FROST_NOISE}${STREET_REFLECTION}\n` +
      shader.fragmentShader.replace('#include <metalnessmap_fragment>', FROST).replace(
        '#include <opaque_fragment>',
        /* glsl */ `{
          vec3 toEye = normalize(cameraPosition - vNsrWorld);
          vec3 n = normalize(vStreetNormal) * (gl_FrontFacing ? 1.0 : -1.0);
          float fresnel = 0.13 + 0.87 * pow(1.0 - clamp(dot(n, toEye), 0.0, 1.0), 5.0);
          vec3 seen = streetReflection(vNsrStraight, reflect(-toEye, n), 0.01, uNight);
          vec3 caked = outgoingLight;
          vec3 mirroredHere = min(seen * fresnel * 2.2, vec3(uStudio > 0.5 ? 0.16 : 4.0));
          outgoingLight = outgoingLight * 0.4 + mirroredHere;
          // A film colours what the glass mirrors and has a little colour of its own: a dark one swallows both.
          if (uTinted > 0.5) outgoingLight += mirroredHere * (2.5 * diffuseColor.rgb - 0.7) + diffuseColor.rgb * (uStudio > 0.5 ? 0.3 : mix(0.22, 0.03, uNight));
          diffuseColor.a = clamp(opacity + fresnel, 0.0, 1.0);
          // Lamp covers are clear: only what they mirror shows.
          if (int(vZone) == ${ZONES.indexOf('mirror')}) {
            outgoingLight = min(seen * 1.4, vec3(uStudio > 0.5 ? 0.9 : 4.0));
            diffuseColor.a = clamp(fresnel * 0.75, 0.0, 1.0);
          } else {
            outgoingLight = mix(outgoingLight, caked, frost);
            diffuseColor.a = mix(diffuseColor.a, 1.0, frost);
          }
          vec3 step_ = fwidth(vPlace);
          if (dentMore().y > 0.0) {
            bool cover = int(vZone) == ${ZONES.indexOf('mirror')};
            float broken = cover ? dentLamp(vPlace) : dentPane(vPlace);
            float line = broken > 0.0 ? dentCracks(vPlace, broken, max(step_.x, max(step_.y, step_.z))) : 0.0;
            float white = max(line, cover ? 0.45 * broken : 0.10 * broken);
            outgoingLight = mix(outgoingLight, vec3(0.92, 0.97, 1.0) * mix(0.6, 0.16, uStudio > 0.5 ? 0.0 : uNight), white);
            diffuseColor.a = max(diffuseColor.a, white);
          }
        }
        #include <opaque_fragment>`,
      );
  },
});

export interface HeroMaterials {
  readonly body: MeshStandardMaterial;
  readonly decals: MeshStandardMaterial;
  readonly glass: MeshStandardMaterial;
  readonly uniforms: HeroUniforms;
  apply(config: VehicleConfig): void;
}

export function createHeroMaterials(ctx: GameContext, decals: Texture): HeroMaterials {
  const uniforms: HeroUniforms = {
    uZoneColor: { value: ZONES.map(() => new Color()) },
    uZoneSurface: { value: ZONES.map(() => new Vector4()) },
    uZoneLight: { value: [5, 4, 6, 6, 0.8, 0] },
    uWear: { value: 0 },
    uHits: { value: [0, 0, 0, 0, 0, 0] },
    uDentBox: { value: new Vector4(1, 2.3, -1.4, 1.3) },
    uDentMore: { value: new Vector2(0.35, 0) },
    uBrakeHeat: { value: 0 },
    uSnow: { value: 0 },
    uTinted: { value: 0 },
    uStudio: { value: 0 },
    uTail: { value: H7_TAIL.clone() },
    uCabin: { value: new Vector3(...CABIN_ENDS.h7) },
    uCarInverse: { value: new Matrix4() },
    uLivery: { value: 0 },
    uSpoilerZone: { value: 0 },
    uKitZone: { value: 0 },
    uShade: { value: new Vector4() },
    uDecals: { value: decals },
    ...cockpitUniforms(),
  };
  const body = ctx.surfaces.standard({ roughness: 1, metalness: 0, side: DoubleSide }, 'surface', extension(uniforms, false), 'fixed');
  const ink = ctx.surfaces.standard(
    { roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    'surface',
    extension(uniforms, true),
    'fixed',
  );
  const glass = ctx.surfaces.standard({ roughness: 0.05, transparent: true, opacity: 0.8, depthWrite: false }, 'none', glassExtension(uniforms), 'fixed');

  return {
    body,
    decals: ink,
    glass,
    uniforms,
    apply(config) {
      paintZones(config, (zone, color, surface) => {
        uniforms.uZoneColor.value[zone]!.copy(color);
        uniforms.uZoneSurface.value[zone]!.set(...surface);
      });
      glass.color.set(config.glass);
      uniforms.uTinted.value = tinted(config);
      uniforms.uCabin.value.set(...CABIN_ENDS[config.model]);
      uniforms.uWear.value = config.wear;
      uniforms.uLivery.value = liveryIndex(config);
      uniforms.uSpoilerZone.value = spoilerZone(config);
      uniforms.uKitZone.value = kitZone(config);
      uniforms.uShade.value.set(...shadeOf(config));
    },
  };
}

/* ---------- Rivals: the same paint, with everything that differs per car read from a texture ---------- */

/**
 * Columns of the fleet texture, one row per car: a colour per zone, then a surface per zone, then
 * lights 0-3 | lights 4-5, wear, kitZone() | brake heat, snow, livery, opacity | glass colour | uTail |
 * hits 0-3 | hits 4-5, tyre radius, worst hit | half width, half length, front axle, rear axle |
 * CABIN_ENDS and spoilerZone() | shadeOf().
 */
export const FLEET = { surface: ZONES.length, lights: 2 * ZONES.length, glass: 2 * ZONES.length + 3, tail: 2 * ZONES.length + 4, dents: 2 * ZONES.length + 5, cabin: 2 * ZONES.length + 8, shade: 2 * ZONES.length + 9, width: 2 * ZONES.length + 10 } as const;

const FLEET_READ = /* glsl */ `
flat varying float vRival;
uniform highp sampler2D uFleet;
vec4 fleetAt(int column) { return texelFetch(uFleet, ivec2(column, int(vRival + 0.5)), 0); }
float fleetLight(int i) { return i < 4 ? fleetAt(${FLEET.lights})[i] : fleetAt(${FLEET.lights + 1})[i - 4]; }
`;

const DENT_FLEET = /* glsl */ `
vec4 dentBox() { return fleetAt(${FLEET.dents + 2}); }
vec2 dentMore() { return fleetAt(${FLEET.dents + 1}).zw; }
float dentHit(int i) { return i < 4 ? fleetAt(${FLEET.dents})[i] : fleetAt(${FLEET.dents + 1})[i - 4]; }
`;

/** A ghost is never damaged. With a plain zero here the compiler drops all of the dents. */
const DENT_NEVER = /* glsl */ `
vec4 dentBox() { return vec4(1.0); }
vec2 dentMore() { return vec2(1.0, 0.0); }
float dentHit(int i) { return 0.0; }
`;

/** Turns the player's shader into one that looks up its car. */
function fromFleet(code: string): string {
  return code
    .replace(DENT_PLAYER, DENT_FLEET)
    .replace(/^uniform \w+ (uZoneColor|uZoneSurface|uZoneLight|uWear|uBrakeHeat|uSnow|uLivery|uTail|uCabin)\b.*$/gm, '')
    .replace(/uZoneColor\[([^\]]+)\]/g, 'fleetAt($1).rgb')
    .replace(/uZoneSurface\[([^\]]+)\]/g, `fleetAt(${FLEET.surface} + $1)`)
    .replace(/uZoneLight\[([^\]]+)\]/g, 'fleetLight($1)')
    .replace(/\buWear\b/g, `fleetAt(${FLEET.lights + 1}).z`)
    .replace(/\buBrakeHeat\b/g, `fleetAt(${FLEET.lights + 2}).x`)
    .replace(/\buSnow\b/g, `fleetAt(${FLEET.lights + 2}).y`)
    .replace(/\buTail\b/g, `fleetAt(${FLEET.tail})`)
    .replace(/\buCabin\b/g, `fleetAt(${FLEET.cabin})`)
    .replace(/\buLivery\b/g, `fleetAt(${FLEET.lights + 2}).z`)
    // The road turns and tilts the car after this shader's own vertex code; vNormal has that already.
    .replace(/normalize\(vStreetNormal\)/g, 'normalize(inverseTransformDirection(vNormal, viewMatrix))');
}

/** A pale shell, brightest where the surface turns away. The last fleet value fades it out next to the player. */
const GHOST = `#include <emissivemap_fragment>
{
  float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  float shell = 0.10 + 0.90 * rim * rim;
  diffuseColor = vec4(vec3(0.0), clamp(0.12 + 0.75 * shell, 0.0, 1.0) * fleetAt(${FLEET.lights + 2}).w);
  totalEmissiveRadiance = vec3(0.30, 0.72, 1.0) * (0.25 + 1.5 * shell) + carGlow * 0.35;
}`;
/** aHub: centre of the wheel in the car, and its side: 1 right, -1 left, doubled for calipers, 0 for the body, 3 for a mud flap. aTurn: steer, camber, spin; for a flap its swing comes last. */
const RIVAL_VERTEX = /* glsl */ `
attribute float aCar;
attribute vec4 aHub;
attribute vec3 aTurn;
flat varying float vRival;
uniform highp sampler2D uFleet;
vec4 fleetAt(int column) { return texelFetch(uFleet, ivec2(column, int(aCar + 0.5)), 0); }
vec3 onWheel(vec3 p) {
  if (aHub.w == 0.0) return p;
  if (aHub.w > 2.5) {
    float c = cos(aTurn.z), s = sin(aTurn.z);
    p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
    return p;
  }
  float side = sign(aHub.w);
  if (abs(aHub.w) > 1.5) p.x *= side;
  else {
    p.xz *= side;
    float c = cos(aTurn.z), s = -sin(aTurn.z);
    p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
  }
  float a = -side * aTurn.y;
  p.xy = vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y);
  float b = -aTurn.x;
  p.xz = vec2(cos(b) * p.x + sin(b) * p.z, cos(b) * p.z - sin(b) * p.x);
  return p;
}
`;

function rivalVertex(shader: string, tiles: readonly [number, number] | null): string {
  const part = tiles
    ? `vPart = (uv + vec2(mod(aCar, ${tiles[0]}.0), floor(aCar / ${tiles[0]}.0))) / vec2(${tiles[0]}.0, ${tiles[1]}.0);`
    : 'vPart = uv;';
  return (
    RIVAL_VERTEX + VERTEX_HEAD.replace(/uniform (mat4 uCarInverse|float uSpoilerZone|float uKitZone|vec4 uShade);\n/g, '').replace(DENT_PLAYER, DENT_FLEET) +
    shader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = onWheel(objectNormal);')
      .replace('#include <begin_vertex>', VERTEX_BODY
        .replace('uSpoilerZone', `fleetAt(${FLEET.cabin}).w`)
        .replace('uKitZone', `fleetAt(${FLEET.lights + 1}).w`)
        .replace(/\buShade\b/g, `fleetAt(${FLEET.shade})`)
        .replace('vPart = uv;', part)
        .replace('vPlace = (uCarInverse * modelMatrix * vec4(position, 1.0)).xyz;', 'vRival = aCar;\ntransformed = onWheel(transformed) + aHub.xyz;\nvPlace = transformed;')
        .replace('vStreetNormal = mat3(modelMatrix) * normal;', 'vStreetNormal = normal;'))
  );
}

/**
 * The same paint for cars that cover few pixels, and for the mirror, which blurs them: one octave of noise instead of
 * three, no scratches or dents, and one look at the street instead of three.
 */
function lighter(code: string): string {
  const swap = (text: string, from: RegExp, to: string): string => {
    if (!from.test(text)) throw new Error(`heroMaterial.ts: the light paint no longer finds ${from}`);
    return text.replace(from, to);
  };
  let out = swap(code, /return carNoise\(p\) \* 0\.55 \+ [^;]+;/, 'return 0.5 + (carNoise(p) - 0.5) * 0.8;');
  out = swap(out, /float scratch = carScratch\([^;]+;/, 'float scratch = 0.0;');
  out = swap(out, /vec3 lacquer = streetReflection\([^;]+;/, 'vec3 lacquer = base;');
  return swap(out, /vec3 around = streetReflection\([^;]+;/, 'vec3 around = base;');
}

export interface RivalMaterials {
  readonly body: MeshStandardMaterial;
  /** For cars further away and for the mirror. */
  readonly light: MeshStandardMaterial;
  readonly ghost: MeshStandardMaterial;
  /** Drawn before the ghost, into the depth buffer only, so that its inside does not show through. */
  readonly ghostDepth: MeshStandardMaterial;
  readonly decals: MeshStandardMaterial;
  readonly glass: MeshStandardMaterial;
}

export function createRivalMaterials(ctx: GameContext, fleet: Texture, atlas: Texture, tiles: readonly [columns: number, rows: number]): RivalMaterials {
  const uniforms = { uFleet: { value: fleet }, uDecals: { value: atlas }, uStudio: { value: 0 } };
  const paint = (decal: boolean, light = false, ghost = false): SurfaceExtension => ({
    key: decal ? 'rival-decal' : ghost ? 'rival-ghost' : light ? 'rival-light' : 'rival-body',
    ownLights: true,
    patch(shader) {
      const own = { uniforms: {}, vertexShader: '', fragmentShader: shader.fragmentShader };
      if (light) own.fragmentShader = own.fragmentShader.replace('#include <normal_fragment_maps>', '');
      extension({} as HeroUniforms, decal).patch(own);
      if (light) own.fragmentShader = lighter(own.fragmentShader);
      Object.assign(shader.uniforms, uniforms);
      const whole = (code: string) => (ghost ? code.replace(DENT_FLEET, DENT_NEVER) : code);
      shader.vertexShader = whole(rivalVertex(shader.vertexShader, decal ? tiles : null));
      const code = whole(fromFleet(own.fragmentShader));
      shader.fragmentShader = FLEET_READ + (ghost ? code.replace('#include <emissivemap_fragment>', GHOST) : code);
    },
  });
  const pane: SurfaceExtension = {
    key: 'rival-glass',
    patch(shader) {
      const own = { uniforms: {}, vertexShader: '', fragmentShader: shader.fragmentShader };
      glassExtension(uniforms).patch(own);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = rivalVertex(shader.vertexShader, null);
      shader.fragmentShader = FLEET_READ + fromFleet(own.fragmentShader)
        .replace('#include <roughnessmap_fragment>', `diffuseColor.rgb = fleetAt(${FLEET.glass}).rgb;\n#include <roughnessmap_fragment>`)
        .replace(/^uniform float uTinted;$/m, '')
        .replace(/\buTinted\b/g, `fleetAt(${FLEET.glass}).a`);
    },
  };
  return {
    body: ctx.surfaces.standard({ roughness: 1, metalness: 0, side: DoubleSide }, 'surface', paint(false), 'vehicle'),
    light: ctx.surfaces.standard({ roughness: 1, metalness: 0, side: DoubleSide }, 'surface', paint(false, true), 'vehicle'),
    ghost: ctx.surfaces.standard({ roughness: 1, metalness: 0, side: DoubleSide, transparent: true, depthWrite: false }, 'none', paint(false, true, true), 'vehicle'),
    ghostDepth: ctx.surfaces.standard({ side: DoubleSide, transparent: true, colorWrite: false }, 'none', paint(false, true, true), 'vehicle'),
    decals: ctx.surfaces.standard(
      { roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
      'surface', paint(true), 'vehicle',
    ),
    glass: ctx.surfaces.standard({ roughness: 0.05, transparent: true, opacity: 0.8, depthWrite: false }, 'none', pane, 'vehicle'),
  };
}
