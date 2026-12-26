export const MAX_VOLUME_LIGHTS = 32;

export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Closed-form in-scattering of point lights along each view ray, so there is no ray marching noise. */
export const VOLUME_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform mat4 uInvViewProj;
uniform vec3 uCamera;
uniform int uCount;
uniform vec3 uLightPos[${MAX_VOLUME_LIGHTS}];
uniform vec3 uLightColor[${MAX_VOLUME_LIGHTS}];
uniform float uDensity;

void main() {
  vec3 color = texture2D(tScene, vUv).rgb;
  if (uDensity > 0.0) {
    float depth = texture2D(tDepth, vUv).r;
    vec4 world = uInvViewProj * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
    vec3 ray = world.xyz / world.w - uCamera;
    float dist = length(ray);
    vec3 dir = ray / dist;
    dist = min(dist, 400.0);
    for (int i = 0; i < ${MAX_VOLUME_LIGHTS}; i++) {
      if (i >= uCount) break;
      vec3 q = uCamera - uLightPos[i];
      float b = dot(dir, q);
      float s = inversesqrt(max(dot(q, q) - b * b, 0.0) + 0.6);
      float glow = s * (atan((dist + b) * s) - atan(b * s));
      color += uLightColor[i] * glow * uDensity * exp(-0.006 * length(q));
    }
  }
  gl_FragColor = vec4(color, 1.0);
}
`;

export const OUTPUT_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uToneMap;
uniform float uExposure;
uniform float uGrade;
uniform float uTime;
uniform vec2 uSize;
/** Wipe line in pixels, negative when there is none. */
uniform float uWipeX;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 color = texture2D(tColor, vUv).rgb;
  if (uBloom > 0.0) color += texture2D(tBloom, vUv).rgb * uBloom;
  color *= uExposure;
  color = mix(clamp(color, 0.0, 1.0), aces(color), uToneMap);
  color = toSrgb(color);

  if (uGrade > 0.0) {
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    vec3 graded = color * mix(vec3(0.82, 1.03, 1.05), vec3(1.10, 1.0, 0.82), smoothstep(0.05, 0.65, luma));
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.45);
    vec2 p = vUv - 0.5;
    graded *= 1.0 - 0.9 * dot(p, p);
    float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
    graded += (grain - 0.5) * 0.02;
    color = mix(color, graded, uGrade);
  }

  if (uWipeX >= 0.0) {
    float d = abs(gl_FragCoord.x - uWipeX) / uSize.y * 1080.0;
    color += vec3(smoothstep(2.0, 1.0, d) + 0.35 * exp(-d / 6.0));
  }
  gl_FragColor = vec4(color, 1.0);
}
`;
