import { drawnGlsl } from './drawnSize';

/**
 * The last pass when the scene is drawn smaller than the canvas, by the cap or a lowered step, in place of edge smoothing alone: it smooths edges,
 * enlarges and sharpens in one go. Edges are found as in antialias.ts, on the source pixel under each pixel of the
 * canvas, and the picture is then read a little to the side of them. Sharpening stays between the darkest and the
 * brightest of the neighbours, so that it draws no halos, and gives way where the contrast is high.
 */
export const UPSCALE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uSize;
uniform float uTime;
uniform float uGrain;
${drawnGlsl()}
const vec3 WEIGHTS = vec3(0.299, 0.587, 0.114);

vec3 at(vec2 uv) { return textureLod(tColor, inUse(uv), 0.0).rgb; }
float luma(vec2 uv) { return dot(at(uv), WEIGHTS); }

/** How far across the edge through the source pixel around \`p\` the picture is to be read, in uv. */
vec2 across(vec2 p, vec2 px) {
  float m = luma(p);
  float n = luma(p + vec2(0.0, px.y)), s = luma(p - vec2(0.0, px.y));
  float e = luma(p + vec2(px.x, 0.0)), w = luma(p - vec2(px.x, 0.0));
  float high = max(m, max(max(n, s), max(e, w)));
  float range = high - min(m, min(min(n, s), min(e, w)));
  if (range < max(0.035, high * 0.11)) return vec2(0.0);
  float ne = luma(p + px), sw = luma(p - px);
  float nw = luma(p + vec2(-px.x, px.y)), se = luma(p + vec2(px.x, -px.y));
  float flatness = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
  float steepness = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  bool horizontal = flatness >= steepness;
  float a = horizontal ? s : w;
  float b = horizontal ? n : e;
  float ga = abs(a - m), gb = abs(b - m);
  float stride = horizontal ? px.y : px.x;
  if (ga >= gb) stride = -stride;
  float edge = 0.5 * ((ga >= gb ? a : b) + m);
  float limit = 0.25 * max(ga, gb);
  vec2 uv = p + (horizontal ? vec2(0.0, stride * 0.5) : vec2(stride * 0.5, 0.0));
  vec2 dir = horizontal ? vec2(px.x, 0.0) : vec2(0.0, px.y);
  vec2 left = uv - dir, right = uv + dir;
  float dl = luma(left) - edge, dr = luma(right) - edge;
  float grow = 1.0;
  for (int i = 0; i < 8; i++) {
    if (abs(dl) >= limit && abs(dr) >= limit) break;
    grow = i < 3 ? 1.0 : i < 6 ? 2.0 : 5.0;
    if (abs(dl) < limit) { left -= dir * grow; dl = luma(left) - edge; }
    if (abs(dr) < limit) { right += dir * grow; dr = luma(right) - edge; }
  }
  // Measured from the pixel of the canvas, so that a slope is as smooth as the canvas allows.
  float tl = max(horizontal ? vUv.x - left.x : vUv.y - left.y, 0.0);
  float tr = max(horizontal ? right.x - vUv.x : right.y - vUv.y, 0.0);
  float ends = tl < tr ? dl : dr;
  float shift = (ends < 0.0) != (m - edge < 0.0) ? max(0.5 - min(tl, tr) / (tl + tr), 0.0) : 0.0;
  // Single pixels that stand out are softened less than at full size: here they are often a thin wire.
  float around = (2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0;
  float lone = smoothstep(0.0, 1.0, clamp(abs(around - m) / range, 0.0, 1.0));
  shift = max(shift, lone * lone * 0.25);
  return horizontal ? vec2(0.0, shift * stride) : vec2(shift * stride, 0.0);
}

vec3 enlarged() {
  vec2 px = 1.0 / uSize;
  vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
  vec3 c = at(vUv), n = at(vUv + dy), s = at(vUv - dy), e = at(vUv + dx), w = at(vUv - dx);
  vec3 low = min(c, min(min(n, s), min(e, w))), high = max(c, max(max(n, s), max(e, w)));
  float range = dot(high - low, WEIGHTS);
  float amount = 0.7;
  // Flat areas end here, after five reads.
  if (range >= max(0.035, dot(high, WEIGHTS) * 0.11)) {
    vec2 shift = across((floor(vUv * uSize) + 0.5) * px, px);
    if (shift != vec2(0.0)) {
      vec2 uv = vUv + shift;
      c = at(uv), n = at(uv + dy), s = at(uv - dy), e = at(uv + dx), w = at(uv - dx);
      low = min(c, min(min(n, s), min(e, w))), high = max(c, max(max(n, s), max(e, w)));
      // Sharpening would bring back the steps that have just been smoothed.
      amount *= 1.0 - min(1.0, 2.0 * length(shift * uSize));
    }
    amount *= 1.0 - 0.6 * smoothstep(0.15, 0.6, range);
  }
  return clamp(c + (c - 0.25 * (n + s + e + w)) * amount, low, high);
}

void main() {
  vec3 color = enlarged();
  // One noise value per pixel hides the steps of an 8-bit screen; the grade adds film grain on top.
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color += grain * (1.0 / 255.0 + uGrain * 0.022 * (1.0 - 0.6 * color));
  gl_FragColor = vec4(color, 1.0);
}
`;
