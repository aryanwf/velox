import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, type Material, type Matrix4, type Texture } from 'three';
import type { GameContext, SurfaceExtension, Vec3 } from '../core/types';
import { GLOWS } from '../core/vehicleSpecs';
import { TrackedAttribute } from './trackedAttribute';
import { ATLAS, drawFirms, FIRMS, PANEL } from './liveries';
import { BEACON, STYLE, SURFACE_COLORS, TAGS, type Style } from './trafficParts';

/**
 * Rounds of the police light bar a second, each with one red and one blue flash. Together they must stay below three
 * flashes a second, the limit for people with photosensitive epilepsy. All patrol cars flash in step, so that several of
 * them do not add up to more.
 */
export const SIREN_CYCLES = 1.25;
/** Added to Look.siren when the player wants less motion: both colours then stay on, dimmed. */
export const SIREN_STEADY = 2;

/** An sRGB colour as the bytes of _col. */
const rgb = (hex: number) => `vec3(${(hex >> 16) & 255}.0, ${(hex >> 8) & 255}.0, ${hex & 255}.0)`;
const linear = (color: Color) => `vec3(${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)})`;
/** Whether the surface is of this colour, unpainted. */
const isColor = (col: string, hex: number) => `(${col}.a < 0.01 && distance(${col}.rgb * 255.0, ${rgb(hex)}) < 2.0)`;

/*
 * One material for every part of every vehicle, so a type costs one draw call per level of detail.
 * What a surface is comes from two vertex attributes written by tools/blender/traffic/output.py:
 *   _col  sRGB colour, and how much of the instance's paint replaces it
 *   _mat  roughness, metalness, ambient occlusion, kind x 20
 * _glow holds the light that the vehicle's own lamps throw on it, baked in Blender.
 * On the number plate, _glow and _extra are its texture coordinates.
 * A negative _extra is the tag of a part that only one style wears; see trafficParts.ts.
 */

/** Dents: how far the skin is pushed in, metres. The same function moves the vertices and bends the light. */
const DENTS = /* glsl */ `
float carHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float carNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(carHash(i), carHash(i + e.yxx), f.x), mix(carHash(i + e.xyx), carHash(i + e.yyx), f.x), f.y),
    mix(mix(carHash(i + e.xxy), carHash(i + e.yxy), f.x), mix(carHash(i + e.xyy), carHash(i + e.yyy), f.x), f.y),
    f.z);
}
float carDent(vec3 p, float damage, float seed) {
  vec3 q = p + 60.0 + seed * 23.0;
  // A few struck places, more of them as the damage grows, first at the corners; the rest of the body stays true.
  float hit = carNoise(q * 0.85) + 0.22 * smoothstep(0.8, 2.0, abs(p.z)) - 0.11;
  hit = smoothstep(0.86 - 0.42 * damage, 1.02 - 0.42 * damage, hit) * smoothstep(0.42, 0.60, p.y);
  // Sheet metal folds: ridges are sharp, hollows are wide.
  float fold = 1.0 - abs(carNoise(q * 2.3) * 2.0 - 1.0);
  return hit * (0.35 + 0.65 * damage) * (0.045 + 0.075 * fold + 0.018 * carNoise(q * 6.5));
}
`;

const VERTEX_HEAD = /* glsl */ `
${DENTS}
attribute vec4 _col;
attribute vec4 _mat;
attribute float _glow;
attribute float _extra;
attribute vec4 iPaint;
attribute vec4 iState;
attribute vec4 iMore;
#ifdef CAR_WHEEL
// The instance is the car, not the wheel: slope and banking tilt every instance about its own origin,
// and only the car's origin keeps the wheels on the body.
attribute vec4 iHub; // middle of the wheel on the car, stretch along the axle
attribute vec3 iTurn; // angle about the vertical, spin about the axle, stretch of the radius
vec3 carRolled(vec3 v) {
  vec2 roll = vec2(sin(iTurn.y), cos(iTurn.y));
  v.yz = vec2(v.y * roll.y - v.z * roll.x, v.y * roll.x + v.z * roll.y);
  vec2 aim = vec2(sin(iTurn.x), cos(iTurn.x));
  return vec3(v.x * aim.y + v.z * aim.x, v.y, v.z * aim.y - v.x * aim.x);
}
#endif
varying vec4 vCarCol;
varying vec4 vCarMat;
varying vec4 vCarPaint;
varying vec4 vCarState;
varying vec4 vCarMore;
varying vec3 vCarPos;
varying vec3 vCarNormal;
varying vec2 vCarSpill;
`;

const VERTEX_BODY = /* glsl */ `
vCarCol = _col;
vCarMat = _mat;
vCarPaint = iPaint;
vCarState = iState;
vCarMore = iMore;
vCarPos = position * iState.w;
vCarNormal = normal;
vCarSpill = vec2(_glow, _extra);
if (iMore.x > 0.0) {
  // Towards the middle of the body, whatever the normal is: split edges must not open.
  vec3 inward = -normalize(vec3(vCarPos.x, vCarPos.y - 0.9, vCarPos.z * 0.35) + 1e-3);
  transformed += inward * carDent(vCarPos, iMore.x, iState.y) / iState.w;
}
// Parts of another style fold into a point. iState.z is the lamp signal plus four times the style.
float carVertexStyle = floor(iState.z * 0.25 + 0.05);
if (_extra < -0.01 && floor(-_extra * ${TAGS.toFixed(1)} + 0.5) != carVertexStyle) transformed = vec3(0.0);
// A firm's trailer and box lose the lettering that the plain ones carry.
if ((carVertexStyle == ${STYLE.freight}.0 || carVertexStyle == ${STYLE.boxed}.0) && abs(vCarPos.x) > 1.2 && vCarPos.y > 2.0
  && (${isColor('_col', SURFACE_COLORS.decal)} || ${isColor('_col', SURFACE_COLORS.ink)})) transformed = vec3(0.0);
#ifdef CAR_WHEEL
  transformed = iHub.xyz + carRolled(transformed * vec3(iHub.w, iTurn.z, iTurn.z));
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
${DENTS}
uniform sampler2D uCarGlyphs;
varying vec4 vCarCol;
varying vec4 vCarMat;
varying vec4 vCarPaint; // linear paint colour, wear 0..1
varying vec4 vCarState; // brake, seed, lamp signal plus four times the style, model scale
varying vec4 vCarMore; // damage, fade, wheel radius or minus the siren, lamp power plus headlights
varying vec3 vCarPos;
varying vec3 vCarNormal;
varying vec2 vCarSpill;

float carBox(float x, float half_, float soft) {
  return smoothstep(half_ + soft, half_ - soft, abs(x));
}

/**
 * A drawn stand-in for the city street: sky slot, two walls with lit windows, rows of lamps, glow at the vanishing point.
 * Being fixed to the world, it slides over the body as the car drives.
 */
vec3 carStreet(vec3 ro, vec3 rd, float blur) {
  vec3 glow = vec3(1.0, 0.74, 0.47);
  float level = exp(-abs(rd.y) * mix(9.0, 4.0, blur));
  float ahead = pow(max(0.0, -rd.z), mix(10.0, 3.0, blur));
  float astern = pow(max(0.0, rd.z), mix(10.0, 3.0, blur));
  vec3 night = mix(vec3(0.030, 0.042, 0.050), vec3(0.055, 0.062, 0.066), smoothstep(0.9, 0.2, rd.y));

  float side = rd.x < 0.0 ? -1.0 : 1.0;
  float reach = (side * 10.0 - ro.x) / (abs(rd.x) < 1e-3 ? side * 1e-3 : rd.x);
  vec3 hit = ro + rd * reach;
  float haze = 1.0 - exp(-reach * 0.012);
  float wall = smoothstep(30.0, 22.0, hit.y);
  if (hit.y > 0.0) {
    // Cells of 2.56 m by 3.4 m; 2.56 divides the origin step.
    vec2 cell = vec2(hit.z / 2.56, hit.y / 3.4);
    vec2 id = floor(cell);
    id.x = mod(id.x, 400.0);
    vec2 f = fract(cell) - 0.5;
    float soft = clamp(0.06 + blur * 0.8 + length(fwidth(cell)), 0.0, 0.9);
    float street = step(id.y, 0.5);
    float lit = step(mix(0.80, 0.42, street), nsrHash(id + side * 17.0));
    float tint = nsrHash(id * 1.7 + 5.0);
    float pane = mix(lit * carBox(f.x, 0.30, soft * 0.4) * carBox(f.y, 0.33, soft * 0.4), mix(0.10, 0.26, street), smoothstep(0.35, 0.9, soft));
    vec3 light = tint > 0.86 ? vec3(0.35, 0.75, 1.0) : tint > 0.74 ? vec3(1.0, 0.30, 0.16) : vec3(1.0, 0.76, 0.47);
    vec3 facade = vec3(0.022, 0.024, 0.024) + light * pane * mix(1.5, 2.6, street);
    night = mix(night, mix(facade, glow * 0.34 * level, haze), wall);
  }
  night += glow * level * (ahead * 1.5 + astern * 0.45);

  if (rd.y > 0.02) {
    vec3 lamp = ro + rd * ((8.4 - ro.y) / rd.y);
    float dz = mod(lamp.z, 32.0) - 16.0;
    float soft = 0.25 + blur * 5.0;
    float bar = carBox(abs(lamp.x) - 5.2, 0.9, soft) * carBox(dz, 0.35, soft);
    night += vec3(1.0, 0.86, 0.62) * bar * 16.0 / (1.0 + blur * blur * 90.0) * exp(-abs(lamp.z - ro.z) * 0.02);
  } else if (rd.y < 0.0) {
    float down = smoothstep(0.0, -0.25, rd.y);
    night = mix(night, vec3(0.018, 0.018, 0.019) + glow * 0.10 * (ahead + astern), down);
  }
  return night;
}

/** 1 inside the band from lo to hi, with a soft pixel at both ends. */
float carBand(float v, float lo, float hi) {
  float soft = max(fwidth(v), 1e-4);
  return smoothstep(lo - soft, lo + soft, v) * smoothstep(hi + soft, hi - soft, v);
}

/** A firm's panel at uv, from its lower left corner; see liveries.ts. */
vec3 carPanel(float firm, vec2 uv, vec2 dx, vec2 dy) {
  vec2 size = vec2(${(PANEL.wide / ATLAS).toFixed(4)}, ${(PANEL.tall / ATLAS).toFixed(4)});
  vec2 at = vec2(mod(firm, 2.0), ${((ATLAS - PANEL.top) / PANEL.tall - 1).toFixed(1)} - floor(firm * 0.5)) + clamp(uv, vec2(0.004, 0.02), vec2(0.996, 0.98));
  return pow(textureGrad(uCarGlyphs, at * size, dx * size, dy * size).rgb, vec3(2.2));
}

float carInside(vec2 uv) {
  return step(abs(uv.x - 0.5), 0.5) * step(abs(uv.y - 0.5), 0.5);
}

/**
 * Where on a panel on a flank this point is: u from left to right as whoever stands on that side sees it, v up. from and
 * to are [z, y].
 */
vec2 carFlank(vec3 p, vec2 from, vec2 to) {
  vec2 uv = (p.zy - from) / (to - from);
  return vec2(p.x > 0.0 ? 1.0 - uv.x : uv.x, uv.y);
}

/** Dark lettering of the number plate at uv: two letters, a digit, a gap, four digits, all from the seed. */
float carPlate(vec2 uv, float seed) {
  vec2 at = vec2((uv.x - 0.05) / 0.90 * 8.0, (uv.y - 0.12) / 0.76);
  float slot = floor(at.x);
  if (slot < 0.0 || slot > 7.0 || slot == 3.0 || at.y < 0.0 || at.y > 1.0) return 0.0;
  float roll = nsrHash(vec2(slot * 3.7 + 1.0, seed * 613.0));
  float glyph = slot < 2.0 ? 10.0 + floor(roll * 25.99) : floor(roll * 9.99);
  vec2 cell = vec2(mod(glyph, 12.0), 2.0 - floor(glyph / 12.0));
  // Twelve by three cells in the upper left of the texture.
  vec2 size = vec2(1.0 / 12.0 * ${(768 / ATLAS).toFixed(4)}, 1.0 / 3.0 * ${(256 / ATLAS).toFixed(4)});
  return textureGrad(uCarGlyphs, vec2(0.0, ${(1 - 256 / ATLAS).toFixed(4)}) + (cell + vec2(fract(at.x), at.y)) * size, dFdx(at) * size, dFdy(at) * size).r;
}

/**
 * What the surface mirrors in a direction along the road: the real street from nsrStreet().
 * That takes the walls to stand beside the player, which is wrong for a car far round a bend. There, and where nothing
 * was captured, the drawn street of the city fills in; other maps have no such street and show the sky alone.
 */
vec3 carSeen(vec3 ro, vec3 rd, float blur) {
  vec4 real = nsrStreet(nsrAlongRoad(rd), blur);
  #ifdef CAR_CITY
    real.a *= smoothstep(17.0, 10.5, abs(vNsrWorld.x));
    return real.a > 0.999 ? real.rgb : mix(carStreet(ro, rd, blur), real.rgb, real.a);
  #else
    return mix(mix(vec3(0.03), vec3(0.10, 0.12, 0.14), smoothstep(-0.1, 0.4, rd.y)), real.rgb, real.a);
  #endif
}

/** Light arriving from all around a surface, for the diffuse part. */
vec3 carAmbient(vec3 n) {
  return vec3(0.012, 0.016, 0.019) * (1.0 + n.y) + vec3(1.0, 0.76, 0.5) * (0.035 * max(0.0, n.y) + 0.030 * abs(n.x) + 0.05 * max(0.0, -n.z) + 0.022 * max(0.0, n.z));
}
`;

const SETUP = /* glsl */ `
int carKind = int(vCarMat.a * 12.75 + 0.5);
vec3 carAlbedo = pow(vCarCol.rgb, vec3(2.2));
float carMask = vCarCol.a;
if (carMask > 0.0) carAlbedo = vCarPaint.rgb * carMask;
int carStyle = int(floor(vCarState.z * 0.25 + 0.05));
// Levels of detail swap through a screen-door fade: one shows the pixels that the other leaves out.
float carFade = vCarMore.y;
if (abs(carFade) < 0.999) {
  float door = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (carFade > 0.0 ? door >= carFade : door < -carFade) discard;
}
float carDamage = vCarMore.x;
// Lamps that are off are dark red plastic.
if (carKind == 1 || carKind == 2) carAlbedo *= 0.12;
if (carKind == 10) carAlbedo = mix(carAlbedo, vec3(0.008, 0.010, 0.012), carPlate(vCarSpill, vCarState.y));
if (vCarMore.z > 0.0 && length(vCarPos.yz) > vCarMore.z * 0.955) {
  // Tread: grooves round the tyre and slanted cuts across it, faded out before they are finer than a pixel.
  float turn = atan(vCarPos.y, vCarPos.z) * 11.459; // 72 cuts
  vec2 tread = vec2(vCarPos.x * 26.0, turn + abs(vCarPos.x) * 9.0);
  vec2 grain = fwidth(tread);
  float groove = smoothstep(0.34, 0.42, abs(fract(tread.x) - 0.5)) * smoothstep(0.7, 0.3, grain.x);
  float cut = smoothstep(0.36, 0.44, abs(fract(tread.y) - 0.5)) * smoothstep(0.7, 0.3, min(grain.y, 1.0));
  // Cuts run together at speed, as the spokes do.
  carAlbedo *= 1.0 - 0.75 * max(groove, cut * 0.8 * (1.0 - vCarPaint.r));
}
// Fast wheels: the spokes give way to a smooth ring, as they do for the eye and for a camera.
// A wheel has no paint, so its instance carries blur, spoke cover and rim radius in that place.
if (vCarMore.z > 0.0) {
  float blur = vCarPaint.r;
  float along = length(vCarPos.yz) / vCarPaint.b;
  float door = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  bool spoke = carKind == 0 && along > 0.32 && along < 0.86 && vCarPos.x > 0.0;
  if (carKind == 11) {
    if (blur < 0.999 && door >= blur) discard;
    // Spokes are wide at the hub and leave more dark between them further out.
    carAlbedo = mix(vec3(0.012), carAlbedo, clamp(vCarPaint.g * mix(1.3, 0.85, along), 0.0, 1.0));
  } else if (spoke && blur > 0.0 && (blur >= 0.999 || door < blur)) discard;
}
float carAo = vCarMat.b;
// A turning wheel cannot carry baked shade: darken whatever is up in the arch.
if (vCarMore.z > 0.0) carAo *= mix(1.0, 0.45, smoothstep(1.1, 1.9, vNsrStraight.y / vCarMore.z));
float carRough = vCarMat.r;
// Fixed colours are lacquered when they are as smooth as the paint: the livery of the police car.
float carLacquer = max(step(0.5, carMask), carKind == 0 && vCarMat.g < 0.1 && abs(carRough - 0.30) < 0.01 ? 1.0 : 0.0);
float carCoat = carLacquer;

// Wear, in the space of the body. The noise plane follows the way the surface faces.
vec3 carFacing = abs(normalize(vCarNormal));
vec2 carUv = carFacing.y > 0.7 ? vCarPos.xz : carFacing.x > carFacing.z ? vCarPos.zy : vCarPos.xy;
vec2 carSeed = vec2(vCarState.y * 37.0, vCarState.y * 11.0) + 40.0;
float carWear = vCarPaint.a;
float carBlotch = nsrNoise(carUv * 3.1 + carSeed);
float carFine = nsrNoise(carUv * 17.0 + carSeed);
// What a style paints on the body itself. Parts of its own are in trafficParts.ts.
float carRust = 0.0;
if (carStyle == ${STYLE.taxi}) {
  // A chequered band along the doors, grey once the squares are finer than a pixel.
  vec2 check = vec2(vCarPos.z / 0.09, (vCarPos.y - 0.60) / 0.07);
  float fine = smoothstep(0.35, 0.9, max(fwidth(check.x), fwidth(check.y)));
  float odd = mix(mod(floor(check.x) + floor(check.y), 2.0), 0.5, fine);
  float band = carBand(vCarPos.y, 0.60, 0.74) * carBand(vCarPos.z, -1.53, 1.53) * step(0.75, abs(vCarPos.x)) * step(0.5, carMask);
  carAlbedo = mix(carAlbedo, mix(vec3(0.006), vec3(0.62, 0.62, 0.58), odd), band);
} else if (carStyle == ${STYLE.icecream}) {
  // A scalloped cream skirt under a pink line.
  float wave = 1.02 + 0.09 * abs(sin(vCarPos.z * 7.854));
  float skirt = (1.0 - smoothstep(wave - 0.008, wave + 0.008, vCarPos.y)) * step(0.5, carMask);
  carAlbedo = mix(carAlbedo, vec3(0.80, 0.72, 0.52), skirt);
  carAlbedo = mix(carAlbedo, vec3(0.60, 0.09, 0.16), carBand(vCarPos.y - wave, 0.035, 0.075) * step(0.5, carMask));
} else if (carStyle == ${STYLE.rust}) {
  float body = step(0.5, carMask);
  // A door from another car on the left, and a boot lid still in primer.
  float roll = fract(vCarState.y * 7.13);
  vec3 door = roll < 0.34 ? vec3(0.30, 0.025, 0.012) : roll < 0.67 ? vec3(0.62, 0.55, 0.38) : vec3(0.02, 0.09, 0.22);
  float isDoor = step(vCarPos.x, -0.7) * carBand(vCarPos.z, -0.93, 0.32) * carBand(vCarPos.y, 0.33, 0.985) * body;
  float primer = step(1.72, vCarPos.z) * step(0.86, vCarPos.y) * step(abs(vCarPos.x), 0.70) * body;
  carAlbedo = mix(mix(carAlbedo, door, isDoor), vec3(0.17, 0.18, 0.17), primer);
  // Rust: eaten through along the sills and the ends, and in a few patches higher up.
  float eaten = nsrNoise(carUv * 2.6 + carSeed) * 0.62 + nsrNoise(carUv * 11.0 - carSeed) * 0.38 + 0.26 * smoothstep(0.85, 0.3, vCarPos.y) + 0.07 * smoothstep(0.6, 1.6, abs(vCarPos.z));
  // The door came later and has hardly any.
  eaten -= 0.2 * isDoor;
  carRust = smoothstep(0.70, 0.76, eaten) * step(0.5, max(carMask, vCarMat.g));
  vec3 rust = mix(vec3(0.085, 0.022, 0.006), vec3(0.30, 0.10, 0.022), nsrNoise(carUv * 29.0 + carSeed));
  // Old lacquer has turned chalky, with an orange stain round each patch.
  carAlbedo = mix(carAlbedo, rust, max(carRust, smoothstep(0.60, 0.72, eaten) * 0.4 * body));
  carRough = mix(carRough, max(carRough, 0.55), body);
  carRough = mix(carRough, 0.88, carRust);
  carCoat *= 0.25 * (1.0 - carRust);
}
// Pictures and stripes of the other styles.
vec3 carDx = dFdx(vCarPos);
vec3 carDy = dFdy(vCarPos);
float carPaintwork = step(0.5, carMask);
float carFirm = floor(vCarState.y * ${FIRMS.length}.0);
/** How much of the surface is a sign lit from behind. */
float carBacklit = 0.0;
if (carStyle == ${STYLE.parcel}) {
  vec2 size = vec2(2.8, 0.7);
  vec2 uv = carFlank(vCarPos, vec2(-0.35, 1.2), vec2(2.45, 1.9));
  float on = carInside(uv) * step(0.85, abs(vCarPos.x)) * carPaintwork;
  vec2 dx = vec2(carDx.z, carDx.y) / size;
  vec2 dy = vec2(carDy.z, carDy.y) / size;
  if (carKind == 9) {
    // The sign along the roof, and the one over the back doors.
    bool back = vCarPos.z > 2.6;
    size = back ? vec2(1.2, 0.3) : vec2(2.1, 0.5);
    uv = back ? (vCarPos.xy - vec2(-0.6, 2.13)) / size : carFlank(vCarPos, vec2(-0.05, 2.52), vec2(2.05, 3.02));
    dx = vec2(back ? carDx.x : carDx.z, carDx.y) / size;
    dy = vec2(back ? carDy.x : carDy.z, carDy.y) / size;
    on = 1.0;
  }
  carAlbedo = mix(carAlbedo, carPanel(carFirm, uv, dx, dy), on);
} else if (carStyle == ${STYLE.freight} || carStyle == ${STYLE.boxed}) {
  bool curtain = carStyle == ${STYLE.freight};
  // The curtain, or the walls of the box; straps, rails and frames stay as they are.
  float cloth = curtain ? carBand(carMask, 0.4, 0.55) : ${isColor('vCarCol', SURFACE_COLORS.panel)} ? 1.0 : 0.0;
  bool back = vCarPos.z > (curtain ? 10.9 : 4.0);
  if (curtain && back) cloth = ${isColor('vCarCol', SURFACE_COLORS.panel)} ? 1.0 : 0.0;
  cloth *= step(1.2, vCarPos.y) * (curtain ? step(1.0, vCarPos.z) : 1.0);
  vec2 from = curtain ? vec2(1.9, 1.75) : vec2(-1.35, 1.75);
  vec2 size = curtain ? vec2(6.4, 1.6) : vec2(4.8, 1.2);
  vec2 uv = carFlank(vCarPos, from, from + size);
  float on = carInside(uv) * step(1.0, abs(vCarPos.x));
  vec2 dx = vec2(carDx.z, carDx.y) / size;
  vec2 dy = vec2(carDy.z, carDy.y) / size;
  if (back) {
    size = curtain ? vec2(2.0, 0.5) : vec2(1.8, 0.45);
    uv = (vCarPos.xy - vec2(-0.5 * size.x, curtain ? 2.3 : 2.4)) / size;
    on = carInside(uv);
    dx = carDx.xy / size;
    dy = carDy.xy / size;
  }
  vec3 print = carPanel(carFirm, uv, dx, dy);
  // Outside the picture the cloth is the firm's colour, which is also the paint of the cab.
  carAlbedo = mix(carAlbedo, mix(vCarPaint.rgb, print, on), cloth);
} else if (carStyle == ${STYLE.advert}) {
  vec2 size = vec2(3.2, 0.8);
  vec2 uv = carFlank(vCarPos, vec2(-2.2, 0.52), vec2(1.0, 1.32));
  float flank = step(1.2, abs(vCarPos.x)) * carPaintwork;
  carBacklit = carInside(uv) * flank;
  float frame = carInside((uv - 0.5) / (1.0 + vec2(0.08, 0.32) / size.y * 0.5) + 0.5) * flank;
  carAlbedo = mix(carAlbedo, vec3(0.012), frame);
  carAlbedo = mix(carAlbedo, carPanel(carFirm, uv, vec2(carDx.z, carDx.y) / size, vec2(carDy.z, carDy.y) / size), carBacklit);
} else if (carStyle == ${STYLE.tuner}) {
  vec3 stripe = fract(vCarState.y * 7.9) < 0.5 ? vec3(0.008) : vec3(0.75);
  // Twin stripes over the top, and slashes along the flanks.
  float ax = abs(vCarPos.x);
  float over = (carBand(ax, 0.09, 0.27) + carBand(ax, 0.31, 0.35)) * step(0.55, carFacing.y);
  float slash = vCarPos.y - (0.50 + 0.11 * (vCarPos.z + 1.5));
  float along = (carBand(slash, 0.0, 0.11) + carBand(slash, 0.14, 0.18) + carBand(slash, 0.21, 0.23)) * carBand(vCarPos.z, -0.95, 1.9) * step(0.8, ax) * step(carFacing.y, 0.6);
  carAlbedo = mix(carAlbedo, stripe, min(1.0, over + along) * carPaintwork);
} else if (carStyle == ${STYLE.camper}) {
  float roll = fract(vCarState.y * 5.3);
  vec3 band = roll < 0.34 ? vec3(0.55, 0.13, 0.012) : roll < 0.67 ? vec3(0.008, 0.16, 0.17) : vec3(0.22, 0.015, 0.03);
  float rise = vCarPos.y - (1.36 + 0.34 * smoothstep(0.4, 1.9, vCarPos.z));
  float on = (carBand(rise, 0.0, 0.16) + carBand(rise, 0.2, 0.25)) * step(0.9, abs(vCarPos.x)) * carPaintwork;
  carAlbedo = mix(carAlbedo, band, on);
  carAlbedo = mix(carAlbedo, band * 0.35, carBand(rise, -0.07, -0.04) * step(0.9, abs(vCarPos.x)) * carPaintwork);
} else if (carStyle == ${STYLE.mattress} && ${isColor('vCarCol', SURFACE_COLORS.ticking)}) {
  // Striped ticking with buttons, and an old stain.
  // The stripes run along the top and stand upright on the long sides.
  float line = carFacing.x > carFacing.y ? vCarPos.z * 8.0 : vCarPos.x * 8.0;
  float fine = smoothstep(0.35, 0.9, fwidth(line));
  float striped = mix(carBand(fract(line), 0.3, 0.52) + carBand(fract(line), 0.62, 0.68), 0.28, fine);
  carAlbedo = mix(carAlbedo, vec3(0.045, 0.10, 0.23), striped);
  vec2 button = fract(vCarPos.xz * vec2(2.6, 2.6)) - 0.5;
  carAlbedo *= 1.0 - 0.45 * smoothstep(0.09, 0.05, length(button)) * step(0.5, carFacing.y) * (1.0 - fine);
  carAlbedo = mix(carAlbedo, vec3(0.20, 0.12, 0.035), 0.45 * smoothstep(0.34, 0.25, length(vCarPos.xz - vec2(0.2, 0.55)) + 0.12 * nsrNoise(carUv * 9.0)));
}
if ((carStyle == ${STYLE.canoe} || carStyle == ${STYLE.rust}) && vCarPos.z > 2.1 && vCarNormal.z > 0.5) {
  // Stickers from places its owner has been.
  float high = carStyle == ${STYLE.canoe} ? 0.88 : 0.73;
  vec2 one = vec2(vCarPos.x + 0.42, vCarPos.y - high);
  vec2 two = vec2(vCarPos.x - 0.40, vCarPos.y - high - 0.01);
  float card = carBand(one.x, -0.14, 0.14) * carBand(one.y, -0.05, 0.05);
  carAlbedo = mix(carAlbedo, vec3(0.75, 0.55, 0.02), card);
  carAlbedo = mix(carAlbedo, vec3(0.01, 0.03, 0.12), card * carBand(one.y, -0.012, 0.022) * carBand(one.x, -0.11, 0.09));
  float disc = smoothstep(0.066, 0.062, length(two));
  carAlbedo = mix(carAlbedo, vec3(0.72), disc);
  carAlbedo = mix(carAlbedo, vec3(0.45, 0.02, 0.015), disc * smoothstep(0.046, 0.042, length(two)));
  carAlbedo = mix(carAlbedo, vec3(0.72), disc * carBand(two.y, -0.008, 0.008) * carBand(two.x, -0.03, 0.03));
}
// Road film: thick on the sills and the tail, thinner up the body.
float carFilm = smoothstep(1.25, 0.25, vCarPos.y + (carBlotch - 0.5) * 0.7) * 0.75;
carFilm += smoothstep(0.35, 0.95, vCarNormal.z) * smoothstep(2.6, 0.4, vCarPos.y) * 0.28;
// Rain has washed runs into it, and carried dirt down from the seams.
float carRun = nsrNoise(vec2(carUv.x * 41.0, carUv.y * 1.3) + carSeed) * (0.5 + 0.5 * nsrNoise(vec2(carUv.x * 9.0, carUv.y * 0.7) + carSeed));
carFilm *= 0.60 + 0.55 * carRun + 0.30 * carFine;
carFilm += (1.0 - carFacing.y) * smoothstep(0.45, 0.80, carRun) * 0.16 * carWear;
carFilm += smoothstep(0.75, 0.35, carAo) * 0.35;
// Soot and scuffs around the damage.
carFilm += carDamage * smoothstep(0.35, 0.75, carBlotch) * 0.45;
float carDirt = carKind == 0 || carKind == 10 || carKind == 11 ? clamp(carFilm * (0.35 + 0.95 * carWear), 0.0, 0.85) : 0.0;
carAlbedo = mix(carAlbedo, vec3(0.040, 0.036, 0.031) * (0.7 + 0.6 * carFine), carDirt);
carRough = mix(carRough, 0.85, carDirt);
// Stone chips down to the primer, low on the body.
float carChip = carCoat * step(0.905 - 0.05 * carWear, nsrNoise(carUv * 71.0 + carSeed)) * step(0.52, nsrNoise(carUv * 9.0 - carSeed));
carChip *= smoothstep(1.05, 0.45, vCarPos.y) * carWear;
carAlbedo = mix(carAlbedo, vec3(0.16, 0.15, 0.14), carChip * 0.8);
carRough = mix(carRough, 0.8, carChip);
// Long scrapes to bare metal, in patches that grow with the damage.
vec2 carDrag = vec2(carUv.x * 0.97 + carUv.y * 0.26, carUv.y * 0.97 - carUv.x * 0.26);
float carScrape = smoothstep(0.70, 0.88, nsrNoise(carUv * vec2(1.7, 74.0) + carSeed)) + smoothstep(0.76, 0.92, nsrNoise(carDrag * vec2(2.3, 96.0) + carSeed));
carScrape *= smoothstep(0.92 - 0.42 * carDamage, 1.10 - 0.42 * carDamage, nsrNoise(carUv * 1.9 + carSeed) * 0.75 + carBlotch * 0.35) * step(0.01, carDamage);
carScrape = min(1.0, carScrape) * step(0.01, max(carMask, carLacquer) + step(0.5, vCarMat.g));
carAlbedo = mix(carAlbedo, vec3(0.30, 0.29, 0.28), carScrape * 0.7);
carRough = mix(carRough, 0.42, carScrape);
carCoat *= 1.0 - max(max(carDirt, carChip), carScrape);
diffuseColor.rgb = carKind == 7 || carKind == 8 ? vec3(0.004) : carAlbedo;
`;

/** Bends the normal by the slope of the dents, from screen derivatives, so that it works at any heading. */
const NORMAL = /* glsl */ `
{
  float depth = -carDent(vCarPos, carDamage, vCarState.y);
  vec3 sx = dFdx(vViewPosition);
  vec3 sy = dFdy(vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 slope = sign(det) * (dFdx(depth) * r1 + dFdy(depth) * r2);
  if (carDamage > 0.0 && abs(det) > 1e-12) normal = normalize(abs(det) * normal + slope);
}
`;

const EMISSION = /* glsl */ `
const vec3 CAR_AMBER = vec3(1.0, 0.34, 0.03);
float carBrake = vCarState.x;
float carSide = vCarPos.x < 0.0 ? 1.0 : 2.0;
// Lamp power below 1 means a wreck: its lamps stutter, and one side may be dead for good.
float carPower = min(1.0, vCarMore.w);
float carHead = max(0.0, vCarMore.w - 1.0);
float carAlive = carPower > 0.99 ? 1.0 : carPower * step(0.45, nsrHash(vec2(carSide, vCarState.y * 91.0)));
// Signal: 1 left, 2 right, 3 both flashing amber.
float carSignal = mod(floor(vCarState.z + 0.5), 4.0);
// One tired headlamp on the left of a rusty car, and a dim tail lamp with it. Brake lamps and indicators work.
float carTired = carStyle == ${STYLE.rust} && vCarPos.x < 0.0 ? 1.0 : 0.0;
bool carFlash = (carSignal == 3.0 || carSignal == carSide) && abs(vCarPos.x) > 0.3;
const vec3 carLamp = vec3(1.0, 0.055, 0.016);
// Light bar: a soft red flash on the left, then a blue one on the right; see SIREN_CYCLES. uTime is frame.time.
bool carSteady = -vCarMore.z > 1.5;
float carSiren = max(0.0, carSteady ? -vCarMore.z - ${SIREN_STEADY.toFixed(1)} : -vCarMore.z) * carPower;
float carBeat = fract(uTime * ${SIREN_CYCLES.toFixed(3)});
float carPhase = fract(carBeat * 2.0);
float carPulse = carSiren * (carSteady ? 0.3 : smoothstep(0.0, 0.25, carPhase) * smoothstep(0.9, 0.6, carPhase));
// A tow truck flashes amber on both sides, in the same rounds.
bool carTow = carStyle == ${STYLE.towtruck};
vec3 carRed = carSteady || carBeat < 0.5 ? (carTow ? CAR_AMBER * 0.5 : vec3(1.0, 0.03, 0.02)) * carPulse : vec3(0.0);
vec3 carBlue = carSteady || carBeat >= 0.5 ? (carTow ? CAR_AMBER * 0.4 : vec3(0.05, 0.17, 1.0)) * carPulse : vec3(0.0);
vec3 carGlow = vec3(0.0);
if (carKind == 1) carGlow = carLamp * (2.6 * (1.0 - 0.75 * carTired) + 5.4 * carBrake) * carAlive;
// The outer brake lamps and the daytime strips at the front double as indicators. Hazards have their own battery.
else if (carKind == 2) carGlow = carFlash ? CAR_AMBER * 11.0 : carLamp * mix(0.5 * (1.0 - 0.75 * carTired), 15.0, carBrake) * carAlive;
else if (carKind == 3) carGlow = carRed * 24.0;
else if (carKind == 12) carGlow = carBlue * 30.0;
else if (carKind == 4) carGlow = vec3(1.0, 0.78, 0.50) * 2.2 * carPower;
else if (carKind == 5) carGlow = CAR_AMBER * (carFlash ? 11.0 : 2.0 * carAlive);
else if (carKind == 6) carGlow = carFlash ? CAR_AMBER * 9.0 : mix(vec3(0.86, 0.92, 1.0), vec3(1.0, 0.95, 0.86), step(0.6, vCarState.y) * carHead) * (0.8 + 19.0 * carHead) * carAlive * (1.0 - 0.9 * carTired);
else if (carKind == 8) {
  // A lit cabin seen from too far away to model: bright ceiling, dark seats and heads.
  float seats = nsrNoise(vec2(vCarPos.z * 2.6, 3.0) + carSeed) * 0.45 + 1.62;
  carGlow = vec3(1.0, 0.74, 0.46) * mix(0.10, 0.62, smoothstep(seats - 0.05, seats + 0.10, vCarPos.y)) * (0.7 + 0.5 * smoothstep(2.0, 2.7, vCarPos.y)) * carPower;
} // A firm's sign keeps its own colours.
else if (carKind == 9) carGlow = carStyle == ${STYLE.parcel} ? carAlbedo * 1.1 * (0.15 + 0.85 * carPower) : carAlbedo * vec3(1.0, 0.76, 0.48) * (0.35 + 1.1 * carAo) * (0.15 + 0.85 * carPower);
else if (carKind == 10) carGlow = carAlbedo * 0.16 * carAlive;
carGlow += carAlbedo * 0.55 * carBacklit * carPower;
if (carStyle == ${STYLE.tuner} && carPower > 0.0) {
  // Underglow, steady: its tubes, and its light on the underside and the sills. The road's share is in render.
  float pick = floor(fract(vCarState.y) * ${GLOWS.length.toFixed(1)});
  vec3 hue = ${GLOWS.slice(0, -1).map((hex, i) => `pick == ${i}.0 ? ${linear(new Color(hex))} : `).join('')}${linear(new Color(GLOWS[GLOWS.length - 1]!))};
  if (carKind == 9) carGlow = hue * 9.0 * carPower;
  else if (carKind != 10) carGlow += hue * (carAlbedo + 0.04) * carPower * smoothstep(0.55, 0.3, vCarPos.y) * (0.3 + 1.6 * max(0.0, -normalize(vCarNormal).y));
}
// The glow of the lamps on the paint around them.
if (carKind != 10) {
  float carSpill = vCarSpill.x * vCarSpill.x * 4.0;
  vec3 near = carFlash ? CAR_AMBER * 1.6 : carLamp * (0.40 + 1.3 * carBrake) * carAlive;
  carGlow += (carAlbedo + 0.02) * near * carSpill;
  if (carSiren > 0.0) {
    // Its light on the roof and glass around it; the bar stands where tools/blender/traffic/police.py puts it.
    vec3 bar = carTow ? vec3(${BEACON.join(', ')}) : vec3(0.35, 1.485, 0.28);
      vec3 toRed = bar * vec3(-1.0, 1.0, 1.0) - vCarPos;
      vec3 toBlue = bar - vCarPos;
    vec3 out_ = normalize(vCarNormal);
    carGlow += (carAlbedo + 0.02) * 0.6 * (
      carRed * max(0.0, dot(out_, normalize(toRed)) + 0.1) / (dot(toRed, toRed) + 0.06) +
      carBlue * max(0.0, dot(out_, normalize(toBlue)) + 0.1) / (dot(toBlue, toBlue) + 0.06));
  }
}
totalEmissiveRadiance = carGlow;
`;

const REFLECTION = /* glsl */ `
{
  // The street that the paint mirrors is described along the road.
  vec3 n = nsrStraighten(inverseTransformDirection(normal, viewMatrix));
  vec3 toEye = nsrStraighten(normalize(cameraPosition - vNsrWorld));
  float facing = clamp(dot(n, toEye), 0.0, 1.0);
  // Rain drops standing on the skin: small round lenses, more of them where the rain lands. Gone once smaller than a pixel.
  vec2 dropAt = carUv * 42.0;
  vec2 dropCell = floor(dropAt);
  float dropRoll = nsrHash(dropCell + carSeed);
  vec2 dropOff = fract(dropAt) - 0.5 - (vec2(nsrHash(dropCell + 7.0), nsrHash(dropCell + 19.0)) - 0.5) * 0.5;
  float dropSize = 0.10 + 0.14 * fract(dropRoll * 7.3);
  float drop = step(dropRoll, 0.30 + 0.35 * max(0.0, n.y)) * smoothstep(dropSize, dropSize * 0.75, length(dropOff));
  drop *= smoothstep(0.30, 0.12, length(fwidth(dropAt))) * uWetness;
  vec2 dropTilt = dropOff / dropSize * drop * 0.55;
  vec3 dropU = carFacing.x > carFacing.z && carFacing.y <= 0.7 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 dropV = carFacing.y > 0.7 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  n = normalize(n + dropU * dropTilt.x + dropV * dropTilt.y);
  vec3 bounce = reflect(-toEye, n);
  float grazing = pow(1.0 - facing, 5.0);
  float open = smoothstep(0.15, 0.85, carAo);
  outgoingLight *= mix(1.0, carAo, 0.85);
  #ifndef USE_ENVMAP
    outgoingLight += diffuseColor.rgb * carAmbient(n) * 2.0 * carAo * (1.0 - vCarMat.g);
  #endif
  if (carKind == 7 || carKind == 8) {
    float mirror = 0.05 + 0.85 * grazing;
    vec3 seen = carSeen(vNsrStraight, bounce, 0.03) * mirror;
    #ifdef CAR_GLASS
      // Metalness marks clear lamp covers, which must not dim what is behind them.
      float tint = mix(0.42, 0.03, vCarMat.g);
      diffuseColor.a = clamp(tint + mirror * 0.6, 0.0, 1.0);
      // Crazed glass once the damage is serious.
      vec2 star = carUv * 7.0 + carSeed;
      float crack = smoothstep(0.022, 0.004, abs(nsrNoise(star) - 0.5)) + smoothstep(0.022, 0.004, abs(nsrNoise(star * 1.7 + 9.0) - 0.5));
      crack *= smoothstep(0.45, 0.8, carDamage) * (1.0 - vCarMat.g) * 0.5;
      diffuseColor.a = max(diffuseColor.a, min(0.7, crack));
      outgoingLight = (seen + carAmbient(n) * crack * 1.6) / diffuseColor.a;
    #else
      // Further away the pane is solid; let some of the street ahead show through it.
      vec3 through = carKind == 7 ? carSeen(vNsrStraight, -toEye, 0.35) * vec3(0.10, 0.11, 0.11) * facing : vec3(0.0);
      outgoingLight += seen + through;
    #endif
  } else {
    float gloss = 1.0 - carRough;
    // Clear coat over a base with a little metal flake.
    vec3 coat = carSeen(vNsrStraight, bounce, 0.03) * (0.045 + 0.80 * grazing) * carCoat;
    vec3 base = mix(vec3(0.035 + 0.35 * grazing * gloss), carAlbedo, max(vCarMat.g, carCoat * 0.45));
    #ifdef USE_ENVMAP
      // The map brings its own image-based light; three.js has already added the rough reflection.
      vec3 wide = vec3(0.0);
    #else
      vec3 wide = carSeen(vNsrStraight, bounce, 0.15 + carRough * 0.7) * base * (0.25 + 0.75 * gloss);
    #endif
    outgoingLight += (coat + wide) * open;
  }
}
`;

function patch(defines: string, glyphs: Texture): SurfaceExtension['patch'] {
  return (shader) => {
    shader.uniforms['uCarGlyphs'] = { value: glyphs };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${defines}\n${VERTEX_HEAD}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n#ifdef CAR_WHEEL\nobjectNormal = carRolled(objectNormal);\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${defines}\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SETUP}`)
      // Factors, not values: the wetness code of surfaces.ts sits in the same place.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= carRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vCarMat.g * (1.0 - carDirt);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${NORMAL}`)
      .replace('#include <emissivemap_fragment>', `${EMISSION}\n#include <emissivemap_fragment>`)
      .replace('#include <opaque_fragment>', `${REFLECTION}\n#include <opaque_fragment>`);
  };
}

export interface TrafficMaterials {
  readonly body: Material;
  readonly glass: Material;
  /** For WheelFleet. */
  readonly wheel: Material;
}

export function createTrafficMaterials({ surfaces, track }: GameContext): TrafficMaterials {
  const glyphs = plateGlyphs();
  const city = track.map === 'city' ? '#define CAR_CITY\n' : '';
  const params = { color: 0xffffff, roughness: 1, metalness: 1, emissive: 0xffffff };
  const glass = surfaces.standard({ ...params, transparent: true, depthWrite: false }, 'surface', {
    key: 'traffic-glass',
    patch: patch(`${city}#define CAR_GLASS`, glyphs),
  }, 'vehicle');
  return {
    body: surfaces.standard(params, 'surface', { key: 'traffic', ownLights: true, patch: patch(city, glyphs) }, 'vehicle'),
    wheel: surfaces.standard(params, 'surface', { key: 'traffic-wheel', patch: patch(`${city}#define CAR_WHEEL`, glyphs) }, 'vehicle'),
    glass,
  };
}

/** 0-9 and A-Z, twelve to a row, white on black, and under them the firms of liveries.ts. */
function plateGlyphs(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const g = canvas.getContext('2d')!;
  g.fillRect(0, 0, ATLAS, ATLAS);
  g.fillStyle = '#fff';
  g.font = 'bold 84px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].forEach((c, i) => g.fillText(c, (i % 12) * 64 + 32, Math.floor(i / 12) * 85.33 + 46, 52));
  drawFirms(g);
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/** 0 none, 1 left, 2 right, 3 hazards. */
export type Signal = 0 | 1 | 2 | 3;

/** How one vehicle looks in this frame. */
export interface Look {
  readonly paint: Color;
  /** 0..1, grime and stone chips. */
  wear: number;
  /** 0..1 */
  brake: number;
  /** 0..1, places dirt and dents, and picks the number plate. */
  seed: number;
  signal: Signal;
  /** 0 intact .. 1: scrapes, dents, cracked glass. */
  damage: number;
  /** 0 off .. 1: police light bar. SIREN_STEADY on top of it stops the flashing. */
  siren: number;
  /** Which vehicle of its body this is; see trafficParts.ts. */
  style: Style;
  /** Power of the lamps: 1 is healthy; anything less is a wreck. */
  lights: number;
  /** 0 daytime strips only .. 1 headlights on, as seen from ahead. They throw no light on the road. Needs `lights` 1. */
  head: number;
}

/** The part of a wheel that shows when its spokes blur: a shallow cone between hub and rim, just behind their faces. */
export interface BlurRing {
  /** Metres, as modelled. */
  readonly rim: number;
  /** Distance of the ring from the middle of the wheel along the axle, at the hub and at the rim. */
  readonly hubFace: number;
  readonly rimFace: number;
  /** sRGB colour 0..1 of the spokes. */
  readonly shade: number;
}

/** A copy of a wheel with its blur ring. `scale` is that of the quantised positions. */
export function withBlurRing(source: BufferGeometry, scale: number, { rim, hubFace, rimFace, shade }: BlurRing): BufferGeometry {
  const SEGMENTS = 36;
  const ROWS = [
    [0.30 * rim, hubFace],
    [0.88 * rim, rimFace],
  ] as const;
  const slope = Math.atan2(hubFace - rimFace, 0.58 * rim);
  const count = source.getAttribute('position').count;
  const extra = SEGMENTS * ROWS.length;
  const out = new BufferGeometry();
  const ring = {
    position: (row: number, y: number, z: number) => [ROWS[row]![1] / scale, (y * ROWS[row]![0]) / scale, (z * ROWS[row]![0]) / scale],
    normal: (_: number, y: number, z: number) => [Math.cos(slope), Math.sin(slope) * y, Math.sin(slope) * z],
    _col: () => [shade, shade, shade, 0],
    // Roughness, metalness, occlusion, kind 11 as in SETUP.
    _mat: () => [0.42, 0.75, 0.75, (11 * 20) / 255],
    _glow: () => [0],
    _extra: () => [0],
  };
  for (const [name, values] of Object.entries(ring)) {
    const from = source.getAttribute(name);
    const data = new Float32Array((count + extra) * from.itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < from.itemSize; k++) data[i * from.itemSize + k] = from.getComponent(i, k);
    for (let i = 0; i < extra; i++) {
      const angle = ((i % SEGMENTS) / SEGMENTS) * 2 * Math.PI;
      data.set(values(Math.floor(i / SEGMENTS), Math.cos(angle), Math.sin(angle)), (count + i) * from.itemSize);
    }
    out.setAttribute(name, new BufferAttribute(data, from.itemSize));
  }
  const index = Array.from(source.index!.array);
  for (let i = 0; i < SEGMENTS; i++) {
    const a = count + i;
    const b = count + ((i + 1) % SEGMENTS);
    // Counter-clockwise seen from outside, where the axle points at the viewer.
    index.push(a, a + SEGMENTS, b + SEGMENTS, a, b + SEGMENTS, b);
  }
  out.setIndex(index);
  return out;
}

/** Instances of one model that share the look of their vehicles. */
export class Fleet {
  readonly mesh: InstancedMesh;
  private readonly tracked: TrackedAttribute[] = [];
  private readonly matrices: TrackedAttribute;
  private readonly paint: TrackedAttribute;
  private readonly state: TrackedAttribute;
  private readonly more: TrackedAttribute;

  constructor(source: BufferGeometry, material: Material, private readonly max: number, protected readonly scale: number, private readonly wheelRadius = 0) {
    // Its own geometry object, because the instanced attributes differ; the vertex data stays shared.
    const geometry = new BufferGeometry();
    geometry.setIndex(source.index);
    for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
    this.mesh = new InstancedMesh(geometry, material, max);
    this.paint = this.instanced('iPaint', 4);
    this.state = this.instanced('iState', 4);
    this.more = this.instanced('iMore', 4);
    this.matrices = this.track(this.mesh.instanceMatrix.setUsage(DynamicDrawUsage));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  protected instanced(name: string, size: number): TrackedAttribute {
    const attribute = new InstancedBufferAttribute(new Float32Array(this.max * size), size).setUsage(DynamicDrawUsage);
    this.mesh.geometry.setAttribute(name, attribute);
    return this.track(attribute);
  }

  private track(attribute: InstancedBufferAttribute): TrackedAttribute {
    const tracked = new TrackedAttribute(attribute);
    this.tracked.push(tracked);
    return tracked;
  }

  /** `fade` 0..1 shows that share of the pixels; -fade shows exactly the others. */
  add(matrix: Matrix4, look: Look, fade = 1): void {
    const i = this.mesh.count++;
    const { paint } = look;
    this.matrices.copy(i * 16, matrix.elements);
    this.paint.set4(i * 4, paint.r, paint.g, paint.b, this.wheelRadius > 0 ? look.wear * 0.3 : look.wear);
    this.state.set4(i * 4, look.brake, look.seed, look.signal + (this.wheelRadius > 0 ? 0 : 4 * look.style), this.scale);
    this.more.set4(i * 4, this.wheelRadius > 0 ? 0 : look.damage, fade, this.wheelRadius > 0 ? this.wheelRadius : -look.siren, look.lights + look.head);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.count === 0) return;
    for (const tracked of this.tracked) tracked.send();
  }
}

/** Turning wheels of one design. Each instance stands at the origin of its car; see CAR_WHEEL. */
export class WheelFleet extends Fleet {
  private readonly hub: TrackedAttribute;
  private readonly turn: TrackedAttribute;

  constructor(source: BufferGeometry, material: Material, max: number, scale: number, radius: number) {
    super(source, material, max, scale, radius);
    this.hub = this.instanced('iHub', 4);
    this.turn = this.instanced('iTurn', 3);
  }

  /** `car` has no scale. `aim` is about the vertical, `spin` about the axle; `wide` and `tall` stretch the design. */
  addWheel(car: Matrix4, look: Look, fade: number, at: Vec3, aim: number, spin: number, wide: number, tall: number): void {
    const i = this.mesh.count;
    this.add(car, look, fade);
    this.hub.set4(i * 4, at[0], at[1], at[2], this.scale * wide);
    this.turn.set(i * 3, aim);
    this.turn.set(i * 3 + 1, spin);
    this.turn.set(i * 3 + 2, this.scale * tall);
  }
}
