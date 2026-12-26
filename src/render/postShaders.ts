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
uniform float uGoldenHour;
uniform vec3 uLift;
uniform vec2 uSize;
/** Wipe line in pixels, negative when there is none. */
uniform float uWipeX;
uniform float uBoost;
uniform vec4 uDrops[LENS_DROPS];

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

/** Low sun on snow: cream highlights, blue shade that keeps its detail, a soft shoulder. */
vec3 goldenHour(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(vec3(0.90, 0.965, 1.10), vec3(1.03, 0.995, 0.95), smoothstep(0.12, 0.70, luma));
  c = mix(vec3(luma), c, 1.10);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.45);
  vec2 p = vUv - 0.5;
  return c * (1.0 - 0.30 * smoothstep(0.12, 0.62, dot(p, p)));
}

void main() {
  vec2 uv = vUv;
  vec3 color;
  // Shade of a drop on the lens: dark rim, bright upper edge.
  float shade = 1.0;
  float glint = 0.0;
  float aspect = uSize.x / uSize.y;
  vec2 screen = vec2(vUv.x * aspect, vUv.y);
  for (int i = 0; i < LENS_DROPS; i++) {
    vec4 drop = uDrops[i];
    vec2 d = screen - drop.xy;
    if (drop.z <= 0.0 || dot(d, d) > drop.z * drop.z * 30.0) continue;
    vec2 away = normalize(drop.xy - VANISHING * vec2(aspect, 1.0));
    vec2 q = vec2(dot(d, away) / drop.w, dot(d, vec2(-away.y, away.x))) / drop.z;
    float angle = atan(q.y, q.x);
    float r = length(q) * (1.0 + 0.13 * sin(angle * 2.0 + float(i) * 2.4) + 0.07 * sin(angle * 3.0 + float(i)));
    if (r > 1.0) continue;
    // A drop is a strong lens: it shows a wide view of the street upside down.
    vec2 bent = drop.xy - d / drop.z * (0.03 + 0.12 * r * r);
    uv = clamp(vec2(bent.x / aspect, bent.y), 0.002, 0.998);
    shade = mix(1.15, 0.3, smoothstep(0.62, 0.97, r));
    glint = 0.35 * smoothstep(0.35, 0.8, r) * smoothstep(1.0, 0.85, r) * max(d.y / drop.z, 0.0);
  }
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
  color = color * shade + glint * vec3(0.5, 0.55, 0.55);
  color *= uExposure;
  if (uToneMap > 0.0) {
    // A little crosstalk lets very bright colours burn out to white instead of to a pure hue.
    color = aces(mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), 0.06));
  }
  color = toSrgb(clamp(color, 0.0, 1.0));
  // Ungraded haze is milky: its black is a warm grey.
  color = uLift + color * (1.0 - uLift);
  if (uGrade > 0.0) color = uGoldenHour > 0.0 ? goldenHour(color) : grade(color);

  if (uWipeX >= 0.0) {
    float d = abs(gl_FragCoord.x - uWipeX) / uSize.y * 1080.0;
    color += vec3(smoothstep(2.0, 1.0, d) + 0.35 * exp(-d / 6.0));
  }
  gl_FragColor = vec4(color, 1.0);
}
`;
