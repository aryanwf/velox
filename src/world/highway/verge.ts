import type { SurfaceExtension } from '../../core/types';
import { around, bindHighway, f, lightCode, NOISE, withoutPool, type HighwayUniforms, type Patchable } from './glsl';
import { BARRIER, type CrossSection } from './section';

function patchGround(shader: Patchable, c: CrossSection, uniforms: HighwayUniforms, surface: string, glow = ''): void {
  bindHighway(shader, uniforms);
  shader.vertexShader = `attribute vec2 aRoad;\nvarying vec2 vRoad;\nvarying vec3 vFlat;\n${around(shader.vertexShader, 'begin_vertex', 'vRoad = aRoad;\nvFlat = normal;')}`;
  let fragment = withoutPool(shader.fragmentShader);
  fragment = around(fragment, 'map_fragment', surface);
  fragment = around(fragment, 'metalnessmap_fragment', 'roughnessFactor = rough;');
  fragment = around(fragment, 'normal_fragment_maps', '', 'normal = normalize(mat3(viewMatrix) * nsrAlongRoad(hwN));');
  fragment = around(
    fragment,
    'emissivemap_fragment',
    /* glsl */ `
    vec3 hwGloss = vec3(0.0);
    vec3 hwV = normalize(nsrStraighten(cameraPosition - vNsrWorld));
    vec3 hwFall = vec3(0.0);
    if (vRoad.x < 60.0) hwFall += hwLamps(hwP, hwN, hwV, 14.0, hwGloss) * smoothstep(60.0, 40.0, vRoad.x);
    if (vRoad.x < 14.0) hwFall += hwCars(hwP) * 0.6 * smoothstep(14.0, 9.0, vRoad.x);
    totalEmissiveRadiance += diffuseColor.rgb * hwFall * 0.3183;
    ${glow}`,
  );
  shader.fragmentShader = `varying vec2 vRoad;\nvarying vec3 vFlat;\n${NOISE}\n${lightCode(c)}\n${fragment}`;
}

/** Snow beside the road. aRoad.x is the distance from the paved edge, aRoad.y 0 snow .. 1 river ice. */
const VERGE = /* glsl */ `
vec3 hwP = vNsrStraight;
float s = hwLap(hwP.z);
float off = vRoad.x;
float pixel = max(length(dFdx(hwP.xz)), length(dFdy(hwP.xz)));
vec2 at = vec2(hwP.x, s);
float lumps = hwFbm(at * 0.55);
float ripples = hwNoise(vec2(at.x * 1.1 + at.y * 0.35, at.y * 0.22 - at.x * 0.1) * 2.0);
float grit = hwNoise(at * 9.0);
float near = 1.0 - smoothstep(0.02, 0.25, pixel);
vec3 color = mix(vec3(0.55, 0.61, 0.71), vec3(0.76, 0.79, 0.84), lumps);
// Slush and road dirt, thinning out over the first metres.
float dirt = smoothstep(4.5, 0.0, off + 2.2 * (lumps - 0.5)) * (0.45 + 0.55 * grit);
color = mix(color, vec3(0.13, 0.12, 0.11), clamp(dirt, 0.0, 1.0) * 0.8);
// Dead grass and earth where the wind has swept a crest bare.
float bare = smoothstep(0.66, 0.82, hwFbm(at * 0.09 + 40.0) + 0.12 * (grit - 0.5)) * smoothstep(5.0, 14.0, off);
color = mix(color, vec3(0.09, 0.075, 0.05), bare * 0.7);
float rough = 0.9;
vec2 dh = vec2(0.0);
if (near > 0.0) {
  float e = 0.12;
  dh = vec2(hwFbm((at + vec2(e, 0.0)) * 0.55), hwFbm((at + vec2(0.0, e)) * 0.55)) - lumps;
  dh += 0.12 * (vec2(hwNoise((at + vec2(e, 0.0)) * 4.0), hwNoise((at + vec2(0.0, e)) * 4.0)) - hwNoise(at * 4.0)) * near;
  dh *= near;
}
vec3 hwN = normalize(normalize(vFlat) + vec3(-dh.x, 0.0, dh.y) * 1.6 + vec3(0.12 * (ripples - 0.5), 0.0, 0.0) * near);
// Snow crystals catch the lamps close by.
color *= 1.0 + 0.8 * step(0.985, hwHash(floor(at * 90.0))) * near;
// The river: dark ice, with snow lying on it in long drifts.
float ice = vRoad.y;
if (ice > 0.0) {
  float drift = smoothstep(0.46, 0.62, hwFbm(vec2(at.x * 0.012, at.y * 0.05)) + 0.12 * (hwNoise(at * 0.3) - 0.5));
  float split = smoothstep(0.02, 0.0, abs(hwNoise(at * 0.06 + 11.0) - 0.5)) * near;
  vec3 frozen = mix(vec3(0.035, 0.06, 0.08) + 0.12 * split, vec3(0.6, 0.65, 0.73), drift);
  color = mix(color, frozen, ice);
  rough = mix(rough, mix(0.2, 0.9, drift), ice);
  hwN = normalize(mix(hwN, vec3(0.0, 1.0, 0.0), ice * (1.0 - drift)));
}
diffuseColor.rgb = color;
`;

/** Concrete barrier. aRoad.x is the distance across its outline, aRoad.y is 1 on the side of our carriageway. */
const barrier = (c: CrossSection) => /* glsl */ `
vec3 hwP = vNsrStraight;
float s = hwLap(hwP.z);
vec3 hwN = normalize(vFlat);
float along = max(max(abs(dFdx(hwP.z)), abs(dFdy(hwP.z))), 0.004);
float up = max(max(abs(dFdx(hwP.y)), abs(dFdy(hwP.y))), 0.004);
float block = floor(s / 6.0);
float tone = hwHash(vec2(block, vRoad.y + 2.0));
float grime = hwFbm(vec2(s * 0.8, hwP.y * 3.0));
vec3 color = vec3(0.3, 0.3, 0.29) * mix(0.75, 1.1, tone) * mix(0.65, 1.15, grime);
// Runs of dirt down the face, spray at the foot, black tyre marks here and there.
color *= 1.0 - 0.45 * smoothstep(0.55, 0.9, hwNoise(vec2(s * 3.1, hwP.y * 0.35))) * smoothstep(0.1, 0.7, hwP.y);
color = mix(color, vec3(0.1, 0.095, 0.09), 0.6 * smoothstep(0.42, 0.02, hwP.y + 0.15 * (grime - 0.5)));
float scuff = smoothstep(0.62, 0.8, hwNoise(vec2(s * 0.09, 3.0))) * smoothstep(0.5, 0.75, hwNoise(vec2(s * 0.6, hwP.y * 26.0)));
color = mix(color, vec3(0.02), scuff * 0.6 * smoothstep(0.75, 0.5, hwP.y));
color *= 1.0 - 0.8 * hwBand((fract(s / 6.0 + 0.5) - 0.5) * 6.0, 0.02, along);
float cap = smoothstep(0.5, 0.8, hwN.y + 0.5 * (grime - 0.5)) + 0.5 * smoothstep(0.7, 0.9, grime) * smoothstep(0.35, 0.6, hwN.y);
color = mix(color, vec3(0.66, 0.7, 0.77), clamp(cap, 0.0, 1.0));
float rough = 0.85;
diffuseColor.rgb = color;
// Reflectors: pairs of upright ice-white bars, one pair every half lamp spacing.
float studPitch = ${f(c.lampSpacing / 2)};
float studArea = 0.055 * 0.3;
float studW = max(0.055, along);
float studH = max(0.3, up);
float stud = (hwStripe(s, studPitch, studW, along) + hwStripe(s + 0.16, studPitch, studW, along)) * hwBand(hwP.y - ${f(BARRIER.height * 0.66)}, studH * 0.5, up) * step(hwN.y, 0.5) * studArea / (studW * studH);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.6, 0.66), min(stud * 3.0, 1.0));
`;

const BARRIER_GLOW = /* glsl */ `
float studFar = distance(cameraPosition, vNsrWorld);
totalEmissiveRadiance += vec3(0.62, 0.86, 1.0) * stud * uHwLamps * 3.2 * exp(-studFar / 90.0);
`;

export const vergeExtension = (c: CrossSection, uniforms: HighwayUniforms): SurfaceExtension => ({
  key: 'highway-verge',
  ownLights: true,
  patch: (shader) => patchGround(shader, c, uniforms, VERGE),
});

export const barrierExtension = (c: CrossSection, uniforms: HighwayUniforms): SurfaceExtension => ({
  key: 'highway-barrier',
  ownLights: true,
  patch: (shader) => patchGround(shader, c, uniforms, barrier(c), BARRIER_GLOW),
});
