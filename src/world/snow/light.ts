import { Color, Vector3, type IUniform } from 'three';

/** Shared by snow and foliage: where the sun is, and how light passes through thin snow and needles. */
export interface SunUniforms {
  readonly uSunDirection: IUniform<Vector3>;
  readonly uGlowColor: IUniform<Color>;
}

export function createSunUniforms(): SunUniforms {
  return { uSunDirection: { value: new Vector3(0, 1, 0) }, uGlowColor: { value: new Color(1, 0.72, 0.52) } };
}

/**
 * The light of the cars is balanced for dark asphalt. Snow throws back ten times as much and would burn out, so it
 * takes a smaller share. render adds that light right after lights_fragment_end.
 */
export function softenCarLight(fragment: string, share: string): string {
  return fragment
    .replace('#include <lights_fragment_end>', 'vec3 snowUnlit = reflectedLight.directDiffuse;\n#include <lights_fragment_end>')
    .replace('#include <aomap_fragment>', `reflectedLight.directDiffuse = mix(snowUnlit, reflectedLight.directDiffuse, ${share});\n#include <aomap_fragment>`);
}

export const SNOW_LIGHT_GLSL = {
  head: /* glsl */ `
uniform vec3 uSunDirection;
uniform vec3 uGlowColor;
float snowGlow = 0.0;
float snowSparkle = 0.0;
`,
  /** Wraps the direct light: light soaks into snow and comes out past the edge of the shade, and grains flash. */
  direct: /* glsl */ `
float snowGrain(vec2 id) {
  vec3 p = fract(vec3(id.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void RE_Direct_Snow(const in IncidentLight light, const in vec3 at, const in vec3 n, const in vec3 v, const in vec3 cn,
    const in PhysicalMaterial m, inout ReflectedLight sum) {
  vec3 before = sum.directSpecular;
  RE_Direct_Physical(light, at, n, v, cn, m, sum);
  if (snowGlow <= 0.0) return;
  // Snow is grains and air, not a film: towards a low sun it must not shine like one and lose its relief.
  sum.directSpecular = mix(sum.directSpecular, mix(before, sum.directSpecular, 0.15), snowGlow);
  float nl = dot(n, light.direction);
  float wrapped = clamp((nl + 0.45) / 1.45, 0.0, 1.0);
  float soak = max(wrapped * wrapped - max(nl, 0.0), 0.0);
  // Looking towards the light, thin edges shine through.
  float through = pow(clamp(dot(-v, light.direction), 0.0, 1.0), 4.0) * (0.35 + 0.65 * clamp(1.0 - nl, 0.0, 1.0));
  sum.directDiffuse += light.color * m.diffuseColor * uGlowColor * snowGlow * (0.26 * soak + 0.06 * through);
  if (snowSparkle > 0.0) {
    // Cells stay about two pixels wide at every distance.
    float px = max(length(dFdx(vNsrStraight.xz)), length(dFdy(vNsrStraight.xz)));
    float cell = exp2(ceil(log2(max(px * 0.8, 0.004))));
    vec2 id = floor(vNsrStraight.xz / cell);
    float a = snowGrain(id);
    float b = snowGrain(id + 71.7);
    vec3 facet = normalize(n + (vec3(a, b, fract(a * 57.0 + b)) - 0.5) * 1.1);
    float flash = pow(clamp(dot(facet, normalize(light.direction + v)), 0.0, 1.0), 500.0) * step(0.90, fract(a * 91.7 + b * 13.1));
    sum.directSpecular += light.color * flash * 5.0 * snowSparkle * smoothstep(60.0, 8.0, length(at));
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Snow
`,
};
