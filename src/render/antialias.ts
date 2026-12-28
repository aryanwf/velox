import { drawnGlsl } from './drawnSize';

/**
 * Edge smoothing on the finished picture, after Timothy Lottes' FXAA 3.11. Multisampling averages light before tone
 * mapping, so the edge of a lamp is still a staircase afterwards; this finds those edges and blends along them.
 */
export const ANTIALIAS_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uSize;
uniform float uTime;
uniform float uGrain;
${drawnGlsl()}
float luma(vec2 uv) { return dot(textureLod(tColor, inUse(uv), 0.0).rgb, vec3(0.299, 0.587, 0.114)); }

vec3 smoothed() {
  vec2 px = 1.0 / uSize;
  vec3 centre = textureLod(tColor, inUse(vUv), 0.0).rgb;
  float m = dot(centre, vec3(0.299, 0.587, 0.114));
  float n = luma(vUv + vec2(0.0, px.y)), s = luma(vUv - vec2(0.0, px.y));
  float e = luma(vUv + vec2(px.x, 0.0)), w = luma(vUv - vec2(px.x, 0.0));
  float high = max(m, max(max(n, s), max(e, w)));
  float range = high - min(m, min(min(n, s), min(e, w)));
  if (range < max(0.035, high * 0.11)) return centre;
  float ne = luma(vUv + px), sw = luma(vUv - px);
  float nw = luma(vUv + vec2(-px.x, px.y)), se = luma(vUv + vec2(px.x, -px.y));
  float across = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
  float down = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  bool horizontal = across >= down;
  float a = horizontal ? s : w;
  float b = horizontal ? n : e;
  float ga = abs(a - m), gb = abs(b - m);
  float stride = horizontal ? px.y : px.x;
  if (ga >= gb) stride = -stride;
  float edge = 0.5 * ((ga >= gb ? a : b) + m);
  float limit = 0.25 * max(ga, gb);
  vec2 uv = vUv + (horizontal ? vec2(0.0, stride * 0.5) : vec2(stride * 0.5, 0.0));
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
  float tl = horizontal ? vUv.x - left.x : vUv.y - left.y;
  float tr = horizontal ? right.x - vUv.x : right.y - vUv.y;
  float ends = tl < tr ? dl : dr;
  float shift = (ends < 0.0) != (m - edge < 0.0) ? 0.5 - min(tl, tr) / (tl + tr) : 0.0;
  // Single pixels that stand out are softened a little as well.
  float around = (2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0;
  float lone = smoothstep(0.0, 1.0, clamp(abs(around - m) / range, 0.0, 1.0));
  shift = max(shift, lone * lone * 0.55);
  return textureLod(tColor, inUse(vUv + (horizontal ? vec2(0.0, shift * stride) : vec2(shift * stride, 0.0))), 0.0).rgb;
}

void main() {
  vec3 color = smoothed();
  // One noise value per pixel hides the steps of an 8-bit screen; the grade adds film grain on top.
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color += grain * (1.0 / 255.0 + uGrain * 0.022 * (1.0 - 0.6 * color));
  gl_FragColor = vec4(color, 1.0);
}
`;
