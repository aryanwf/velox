export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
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
uniform vec3 uLift;
uniform float uTime;
uniform vec2 uSize;
/** Wipe line in pixels, negative when there is none. */
uniform float uWipeX;
uniform float uBoost;

const vec2 VANISHING = vec2(0.5, 0.575);

vec3 light(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  if (uBloom > 0.0) c += texture2D(tBloom, uv).rgb * uBloom;
  return c;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

/** Values from docs/ART_BIBLE.md, section 10. */
vec3 grade(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Cream belongs to warm light; cyan jets and signs keep their colour.
  float cool = smoothstep(0.0, 0.12, c.b - c.r);
  vec3 high = mix(vec3(1.06, 0.98, 0.86), vec3(0.98, 1.0, 1.02), cool);
  c *= mix(vec3(0.72, 0.98, 1.16), high, smoothstep(0.1, 0.72, luma));
  c = mix(vec3(luma), c, mix(0.72, 1.05, smoothstep(0.05, 0.45, luma)));
  c = max(c - 0.022, 0.0) / 0.978;
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.55);
  vec2 p = (vUv - vec2(0.5, 0.56)) * vec2(1.0, 1.05);
  c *= 1.0 - 0.95 * smoothstep(0.08, 0.62, dot(p, p));
  return c;
}

void main() {
  vec2 uv = vUv;
  vec3 color;
  if (uBoost > 0.01) {
    // Boost pulls the picture towards the vanishing point and lets the lens fringe a little at the edges.
    vec2 out_ = vUv - VANISHING;
    float r2 = dot(out_, out_);
    uv -= out_ * r2 * 0.09 * uBoost;
    vec2 fringe = out_ * r2 * 0.014 * uBoost;
    color = vec3(light(uv - fringe).r, light(uv).g, light(uv + fringe).b);
  } else {
    color = light(uv);
  }
  color *= uExposure;
  if (uToneMap > 0.0) {
    // A little crosstalk lets very bright colours burn out to white instead of to a pure hue.
    color = aces(mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), 0.06));
  }
  color = toSrgb(clamp(color, 0.0, 1.0));
  // Ungraded haze is milky: its black is a warm grey.
  color = uLift + color * (1.0 - uLift);
  if (uGrade > 0.0) color = grade(color);

  // One noise value per pixel hides the steps of an 8-bit screen; the grade adds film grain on top.
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color += grain * (uToneMap / 255.0 + uGrade * 0.022 * (1.0 - 0.6 * color));
  if (uWipeX >= 0.0) {
    float d = abs(gl_FragCoord.x - uWipeX) / uSize.y * 1080.0;
    color += vec3(smoothstep(2.0, 1.0, d) + 0.35 * exp(-d / 6.0));
  }
  gl_FragColor = vec4(color, 1.0);
}
`;
