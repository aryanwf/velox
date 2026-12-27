import { BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, type Color, type Material, type Matrix4 } from 'three';
import type { GameContext, SurfaceExtension } from '../core/types';

/*
 * One material for every part of every vehicle, so a type costs one draw call per level of detail.
 * What a surface is comes from two vertex attributes written by tools/blender/traffic/output.py:
 *   _col  sRGB colour, and how much of the instance's paint replaces it
 *   _mat  roughness, metalness, ambient occlusion, kind x 20
 * _lamps and _pods hold the light that the vehicle's own lamps and pods throw on it, baked in Blender.
 */

const VERTEX_HEAD = /* glsl */ `
attribute vec4 _col;
attribute vec4 _mat;
attribute float _lamps;
attribute float _pods;
attribute vec4 iPaint;
attribute vec4 iState;
varying vec4 vCarCol;
varying vec4 vCarMat;
varying vec4 vCarPaint;
varying vec4 vCarState;
varying vec3 vCarPos;
varying vec3 vCarNormal;
varying vec2 vCarSpill;
`;

const VERTEX_BODY = /* glsl */ `
vCarCol = _col;
vCarMat = _mat;
vCarPaint = iPaint;
vCarState = iState;
vCarPos = position * iState.w;
vCarNormal = normal;
vCarSpill = vec2(_lamps, _pods);
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec4 vCarCol;
varying vec4 vCarMat;
varying vec4 vCarPaint; // linear paint colour, wear 0..1
varying vec4 vCarState; // brake (-1: dead lights), seed, lamp signal, model scale
varying vec3 vCarPos;
varying vec3 vCarNormal;
varying vec2 vCarSpill;

float carBox(float x, float half_, float soft) {
  return smoothstep(half_ + soft, half_ - soft, abs(x));
}

/**
 * The street as a reflection sees it: sky slot, two walls with lit windows, rows of lamps, glow at the vanishing point.
 * Stands in for an environment map. Being fixed to the world, it slides over the body as the car drives.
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
float carAo = vCarMat.b;
float carRough = vCarMat.r;
float carCoat = step(0.5, carMask);

// Wear, in the space of the body. The noise plane follows the way the surface faces.
vec3 carFacing = abs(normalize(vCarNormal));
vec2 carUv = carFacing.y > 0.7 ? vCarPos.xz : carFacing.x > carFacing.z ? vCarPos.zy : vCarPos.xy;
vec2 carSeed = vec2(vCarState.y * 37.0, vCarState.y * 11.0) + 40.0;
float carWear = vCarPaint.a;
float carBlotch = nsrNoise(carUv * 3.1 + carSeed);
float carFine = nsrNoise(carUv * 17.0 + carSeed);
// Road film: thick on the sills and the tail, thinner up the body.
float carFilm = smoothstep(1.25, 0.25, vCarPos.y + (carBlotch - 0.5) * 0.7) * 0.75;
carFilm += smoothstep(0.35, 0.95, vCarNormal.z) * smoothstep(2.6, 0.4, vCarPos.y) * 0.28;
// Rain has washed runs into it, and carried dirt down from the seams.
float carRun = nsrNoise(vec2(carUv.x * 41.0, carUv.y * 1.3) + carSeed) * (0.5 + 0.5 * nsrNoise(vec2(carUv.x * 9.0, carUv.y * 0.7) + carSeed));
carFilm *= 0.60 + 0.55 * carRun + 0.30 * carFine;
carFilm += (1.0 - carFacing.y) * smoothstep(0.45, 0.80, carRun) * 0.16 * carWear;
carFilm += smoothstep(0.75, 0.35, carAo) * 0.35;
float carDirt = carKind == 0 ? clamp(carFilm * (0.35 + 0.95 * carWear), 0.0, 0.85) : 0.0;
carAlbedo = mix(carAlbedo, vec3(0.040, 0.036, 0.031) * (0.7 + 0.6 * carFine), carDirt);
carRough = mix(carRough, 0.85, carDirt);
// Stone chips down to the primer, low on the body.
float carChip = carCoat * step(0.905 - 0.05 * carWear, nsrNoise(carUv * 71.0 + carSeed)) * step(0.52, nsrNoise(carUv * 9.0 - carSeed));
carChip *= smoothstep(1.05, 0.45, vCarPos.y) * carWear;
carAlbedo = mix(carAlbedo, vec3(0.16, 0.15, 0.14), carChip * 0.8);
carRough = mix(carRough, 0.8, carChip);
carCoat *= 1.0 - max(carDirt, carChip);
diffuseColor.rgb = carKind == 7 || carKind == 8 ? vec3(0.004) : carAlbedo;
`;

const EMISSION = /* glsl */ `
float carBrake = max(0.0, vCarState.x);
float carAlive = step(-0.5, vCarState.x);
// Signal: 1 left, 2 right, 3 both flashing amber, 4 white lamps.
int carSignal = int(vCarState.z + 0.5);
bool carFlash = carSignal == 3 || (carSignal == 1 && vCarPos.x < -0.3) || (carSignal == 2 && vCarPos.x > 0.3);
vec3 carLamp = carSignal == 4 ? vec3(1.0, 0.92, 0.80) : vec3(1.0, 0.055, 0.016);
vec3 carGlow = vec3(0.0);
if (carKind == 1) carGlow = carLamp * (4.2 + 3.6 * carBrake);
else if (carKind == 2) carGlow = carFlash ? vec3(1.0, 0.34, 0.03) * 9.0 : carLamp * mix(1.1, 11.0, carBrake);
else if (carKind == 3) carGlow = vec3(0.16, 0.66, 1.0) * 2.4;
else if (carKind == 4) carGlow = vec3(1.0, 0.78, 0.50) * 2.2;
else if (carKind == 5) carGlow = vec3(1.0, 0.34, 0.04) * (carFlash ? 9.0 : 2.2);
else if (carKind == 6) carGlow = vec3(0.86, 0.92, 1.0) * 0.8;
else if (carKind == 8) {
  // A lit cabin seen from too far away to model: bright ceiling, dark seats and heads.
  float seats = nsrNoise(vec2(vCarPos.z * 2.6, 3.0) + carSeed) * 0.45 + 1.62;
  carGlow = vec3(1.0, 0.74, 0.46) * mix(0.10, 0.62, smoothstep(seats - 0.05, seats + 0.10, vCarPos.y)) * (0.7 + 0.5 * smoothstep(2.0, 2.7, vCarPos.y));
} else if (carKind == 9) carGlow = carAlbedo * vec3(1.0, 0.76, 0.48) * (0.35 + 1.1 * carAo);
// The glow of the lamps on the paint around them, and of the pods on the wells and the floor.
vec2 carSpill = vCarSpill * vCarSpill * 4.0;
carGlow += (carAlbedo + 0.02) * (carLamp * carSpill.x * (0.55 + 0.9 * carBrake) + vec3(0.16, 0.66, 1.0) * carSpill.y * 0.6);
// Hazard lights run on their own battery.
totalEmissiveRadiance = carGlow * (carFlash && carKind != 0 ? 1.0 : carAlive);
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
  outgoingLight += diffuseColor.rgb * carAmbient(n) * 2.0 * carAo * (1.0 - vCarMat.g);
  if (carKind == 7 || carKind == 8) {
    float mirror = 0.05 + 0.85 * grazing;
    vec3 seen = carStreet(vNsrStraight, bounce, 0.03) * mirror;
    #ifdef CAR_GLASS
      // Metalness marks clear lamp covers, which must not dim what is behind them.
      float tint = mix(0.42, 0.03, vCarMat.g);
      diffuseColor.a = clamp(tint + mirror * 0.6, 0.0, 1.0);
      outgoingLight = seen / diffuseColor.a;
    #else
      // Further away the pane is solid; let some of the street ahead show through it.
      vec3 through = carKind == 7 ? carStreet(vNsrStraight, -toEye, 0.35) * vec3(0.10, 0.11, 0.11) * facing : vec3(0.0);
      outgoingLight += seen + through;
    #endif
  } else {
    float gloss = 1.0 - carRough;
    // Clear coat over a base with a little metal flake.
    vec3 coat = carStreet(vNsrStraight, bounce, 0.05) * (0.045 + 0.80 * grazing) * carCoat;
    vec3 base = mix(vec3(0.035 + 0.35 * grazing * gloss), carAlbedo, max(vCarMat.g, carCoat * 0.45));
    vec3 wide = carStreet(vNsrStraight, bounce, 0.15 + carRough * 0.7) * base * (0.25 + 0.75 * gloss);
    outgoingLight += (coat + wide) * open;
  }
}
`;

function patch(defines: string): SurfaceExtension['patch'] {
  return (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${defines}\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SETUP}`)
      // Factors, not values: the wetness code of surfaces.ts sits in the same place.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= carRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vCarMat.g * (1.0 - carDirt);')
      .replace('#include <emissivemap_fragment>', `${EMISSION}\n#include <emissivemap_fragment>`)
      .replace('#include <opaque_fragment>', `${REFLECTION}\n#include <opaque_fragment>`);
  };
}

export interface TrafficMaterials {
  readonly body: Material;
  readonly glass: Material;
}

export function createTrafficMaterials({ surfaces }: GameContext): TrafficMaterials {
  const params = { color: 0xffffff, roughness: 1, metalness: 1, emissive: 0xffffff };
  const glass = surfaces.standard({ ...params, transparent: true, depthWrite: false }, 'surface', {
    key: 'traffic-glass',
    patch: patch('#define CAR_GLASS'),
  }, 'vehicle');
  return {
    body: surfaces.standard(params, 'surface', { key: 'traffic', ownLights: true, patch: patch('') }, 'vehicle'),
    glass,
  };
}

/** 0 none, 1 left, 2 right, 3 hazards; 4 turns the red lamps white. */
export type Signal = 0 | 1 | 2 | 3 | 4;

/** Instances of one model that share the paint and state of their vehicles. */
export class Fleet {
  readonly mesh: InstancedMesh;
  private readonly paint: InstancedBufferAttribute;
  private readonly state: InstancedBufferAttribute;

  constructor(source: BufferGeometry, material: Material, max: number, private readonly scale: number) {
    // Its own geometry object, because the instanced attributes differ; the vertex data stays shared.
    const geometry = new BufferGeometry();
    geometry.setIndex(source.index);
    for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
    this.paint = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    this.state = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute('iPaint', this.paint);
    geometry.setAttribute('iState', this.state);
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** `brake` 0..1, or -1 when the lights have failed. */
  add(matrix: Matrix4, paint: Color, wear: number, brake: number, seed: number, signal: Signal = 0): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, matrix);
    this.paint.setXYZW(i, paint.r, paint.g, paint.b, wear);
    this.state.setXYZW(i, brake, seed, signal, this.scale);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  end(): void {
    if (this.mesh.count === 0) return;
    this.mesh.instanceMatrix.needsUpdate = this.paint.needsUpdate = this.state.needsUpdate = true;
  }
}
