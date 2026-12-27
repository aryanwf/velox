import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three';
import type { Rng } from '../core/rng';
import type { SurfaceExtension } from '../core/types';
import { around, CITY_NOISE } from './glsl';

export const SIGN_ATTRIBUTES = ['aSignColor', 'aSign'] as const;

const CELLS = 8;
const CELL = 128;
/** The first two rows are icons for the head of a sign; the rest are letters. */
const ICONS = 16;

/** 64 invented glyphs in the red channel. Letters share a stroke set, so they look like one script. */
export function glyphAtlas(rng: Rng): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELLS * CELL;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let i = 0; i < CELLS * CELLS; i++) {
    g.save();
    g.translate((i % CELLS) * CELL + CELL / 2, Math.floor(i / CELLS) * CELL + CELL / 2);
    g.lineWidth = 13;
    if (i < ICONS) icon(g, i, rng);
    else letter(g, rng);
    g.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  return texture;
}

function line(g: CanvasRenderingContext2D, ...points: number[]): void {
  g.beginPath();
  g.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  g.stroke();
}

function arc(g: CanvasRenderingContext2D, x: number, y: number, r: number, from: number, to: number): void {
  g.beginPath();
  g.arc(x, y, r, from * Math.PI, to * Math.PI);
  g.stroke();
}

/** Trades of a port and a foundry. */
function icon(g: CanvasRenderingContext2D, i: number, rng: Rng): void {
  switch (i % 8) {
    case 0: // half moon
      arc(g, 0, 0, 38, 0, 2);
      g.beginPath();
      g.arc(0, 0, 32, 0, Math.PI);
      g.fill();
      break;
    case 1: // three waves
      for (const y of [-26, 0, 26]) {
        arc(g, -20, y, 20, 1, 2);
        arc(g, 20, y, 20, 0, 1);
      }
      break;
    case 2: // cogwheel
      arc(g, 0, 0, 24, 0, 2);
      for (let k = 0; k < 8; k++) line(g, Math.cos((k * Math.PI) / 4) * 28, Math.sin((k * Math.PI) / 4) * 28, Math.cos((k * Math.PI) / 4) * 42, Math.sin((k * Math.PI) / 4) * 42);
      break;
    case 3: // bell
      arc(g, 0, -4, 28, 1, 2);
      line(g, -28, -4, -34, 24, 34, 24, 28, -4);
      dot(g, 0, 38, 8);
      break;
    case 4: // key
      arc(g, 0, -24, 17, 0, 2);
      line(g, 0, -7, 0, 42);
      line(g, 0, 22, 20, 22);
      line(g, 0, 40, 20, 40);
      break;
    case 5: // fish
      arc(g, -8, 22, 38, 1.22, 1.78);
      arc(g, -8, -22, 38, 0.22, 0.78);
      line(g, 18, 0, 42, -20, 42, 20, 18, 0);
      break;
    case 6: // globe on its orbit
      g.beginPath();
      g.ellipse(0, 0, 44, 16, -0.5, 0, 7);
      g.stroke();
      dot(g, 0, 0, 14);
      dot(g, 34, -26, 9);
      break;
    default: // flame of a lamp, leaning either way
      g.scale(rng.chance(0.5) ? 1 : -1, 1);
      arc(g, 0, 10, 28, -0.1, 1.1);
      line(g, 26, 2, 4, -42, -8, -14, -20, -24, -27, 2);
  }
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}

/** Letters are one or two bows, open to different sides, with dots that change their sound. */
function letter(g: CanvasRenderingContext2D, rng: Rng): void {
  const turn = rng.int(4) * 0.5;
  switch (rng.int(6)) {
    case 0: // one wide bow
      arc(g, 0, 0, 34, turn, turn + 1.25);
      break;
    case 1: // two bows back to back
      arc(g, -30, 0, 27, 1.5, 2.5);
      arc(g, 30, 0, 27, 0.5, 1.5);
      break;
    case 2: // a wave
      arc(g, 0, -19, 19, 0.5, 2);
      arc(g, 0, 19, 19, 1.5, 3);
      break;
    case 3: // a bow on a line
      arc(g, 0, 4, 28, 1, 2);
      line(g, -38, 34, 38, 34);
      break;
    case 4: // two bows on top of each other
      arc(g, 0, -6, 24, 1, 2);
      arc(g, 0, 30, 24, 1, 2);
      break;
    default: // a ring with a tail
      arc(g, 0, -12, 23, 0, 2);
      arc(g, 23, 12, 23, 0.5, 1);
  }
  for (const [x, y] of rng.pick([[[0, 0]], [[34, -34]], [[-34, -34], [34, -34]], [[0, 40]], [[-34, 36]], []] as const)) dot(g, x, y, 9);
}

const FRAGMENT = /* glsl */ `
uniform float uNight;
uniform sampler2D uGlyphs;
varying vec3 vSignPos;
flat varying vec3 vSignSize;
flat varying vec3 vSignNormal;
flat varying vec4 vSignColor;
flat varying vec4 vSign;

float signBox(vec2 p, vec2 h, float r) {
  vec2 d = abs(p) - h + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

/** The outline of a sign: negative inside. h: half its size. */
float signOutline(vec2 p, vec2 h, float shape) {
  float side = min(h.x, h.y);
  if (shape < 0.5) return signBox(p, h, side * 0.12);
  if (shape < 1.5) return signBox(p, h, side);
  if (shape < 2.5) return p.y > h.y - h.x ? length(p - vec2(0.0, h.y - h.x)) - h.x : signBox(p, h, 0.0);
  if (shape < 3.5) {
    float count = max(1.0, floor(max(h.x, h.y) / side + 0.5));
    float pitch = 2.0 * max(h.x, h.y) / count;
    vec2 q = h.y > h.x ? p : p.yx;
    q.y = (fract((q.y + max(h.x, h.y)) / pitch) - 0.5) * pitch;
    return length(q) - min(side, pitch * 0.5);
  }
  return max(signBox(p, h, 0.0), (h.x - abs(p.x)) * 0.62 - (p.y + h.y) * 0.78);
}

/** A picture for a wall: a bright disc over dark water, with rings around it and its light on the waves. */
vec3 signPicture(vec2 uv, float seed) {
  vec3 disc = cityHash(vec2(seed, 3.0)) < 0.5 ? vec3(1.0, 0.16, 0.07) : vec3(1.0, 0.55, 0.08);
  vec2 at = (uv - vec2(0.5 + 0.16 * (cityHash(vec2(seed, 1.0)) - 0.5), 0.63)) * vec2(1.0, 1.3);
  float r = length(at);
  vec3 c = mix(vec3(0.03, 0.09, 0.26), vec3(0.09, 0.26, 0.42), smoothstep(0.35, 1.0, uv.y));
  c += vec3(0.1, 0.2, 0.34) * smoothstep(0.012, 0.004, abs(fract(r * 7.0) - 0.5) / 7.0) * step(0.24, r) * smoothstep(0.7, 0.3, r);
  c = mix(c, disc, smoothstep(0.215, 0.205, r));
  if (uv.y < 0.36) {
    float wave = cityNoise(vec2(uv.x * 7.0 + seed, uv.y * 42.0));
    float path = smoothstep(0.24, 0.02, abs(at.x) + 0.2 * (wave - 0.5));
    c = mix(vec3(0.012, 0.035, 0.09), disc * 0.9, path * step(0.45, wave));
  }
  return c;
}

vec3 signAlbedo;
vec3 signEmissive;

void signFace() {
  vec3 n = vSignNormal;
  // The two thin directions are the rim of the box; text only goes on its large face.
  float width = abs(n.x) > 0.5 ? vSignSize.z : vSignSize.x;
  float height = vSignSize.y;
  float across = abs(n.x) > 0.5 ? -vSignPos.z * n.x : vSignPos.x * n.z;
  vec2 p = vec2(across * width, vSignPos.y * height);
  float build = vSign.y;
  float seed = vSign.x;
  float shape = vSign.z;
  float power = vSignColor.a;
  vec3 tint = vSignColor.rgb;
  float px = max(fwidth(p.x), fwidth(p.y));
  signAlbedo = vec3(0.03);
  signEmissive = vec3(0.0);
  bool face = abs(n.y) < 0.5 && width > 0.45;
  if (!face) {
    // Only a board has straight sides to show.
    if (shape > 0.5) discard;
    signAlbedo = build < 0.5 ? tint * 0.25 : vec3(0.03);
    return;
  }
  vec2 h = vec2(width, height) * 0.5;
  if (build > 2.5) {
    // A bare lamp panel, for floodlights.
    signAlbedo = vec3(0.1);
    signEmissive = tint * power * 5.0;
    return;
  }
  if (build > 1.5) {
    vec3 art = signPicture(p / vec2(width, height) + 0.5, seed);
    float inside = smoothstep(px, -px, signBox(p, h - 0.12, 0.0));
    signAlbedo = art * 0.4 * inside;
    signEmissive = art * inside * power * 1.5;
    return;
  }

  bool tall = height > width;
  float along = tall ? h.y - p.y : p.x + h.x;
  float cross_ = tall ? p.x : p.y;
  float shortSide = min(width, height);
  float longSide = max(width, height);
  float margin = shortSide * (shape < 0.5 ? 0.16 : shape > 2.5 && shape < 3.5 ? 0.0 : 0.36);
  float count = shape > 2.5 && shape < 3.5 ? max(1.0, floor(longSide / shortSide + 0.5)) : max(1.0, floor((longSide - 2.0 * margin) / (shortSide * 0.78)));
  float pitch = (longSide - 2.0 * margin) / count;
  float at = (along - margin) / pitch;
  float index = floor(at);
  float ink = 0.0;
  vec2 local = vec2(fract(at) - 0.5, cross_ / pitch);
  // Atlas gradients come from the continuous position, so cell borders do not break mipmapping.
  vec2 uvPixel = vec2(px) / pitch * ${(1 / CELLS).toFixed(4)};
  if (index >= 0.0 && index < count && abs(local.y) < 0.5) {
    vec4 k = cityHash4(vec2(index + 1.0, seed));
    vec2 cellUv = (tall ? vec2(local.y, -local.x) : vec2(local.x, local.y)) * (shape > 2.5 && shape < 3.5 ? 1.5 : 1.0);
    if (max(abs(cellUv.x), abs(cellUv.y)) > 0.5) cellUv = vec2(0.5);
    float id = index < 0.5 ? floor(k.x * ${ICONS}.0) : ${ICONS}.0 + floor(k.x * ${CELLS * CELLS - ICONS}.0);
    vec2 cell = vec2(mod(id, ${CELLS}.0), ${CELLS - 1}.0 - floor(id / ${CELLS}.0));
    vec2 uv = (cell + 0.5 + cellUv * 0.98) / ${CELLS}.0;
    ink = textureGrad(uGlyphs, uv, vec2(uvPixel.x, 0.0), vec2(0.0, uvPixel.y)).r;
    ink = smoothstep(0.3, 0.6, ink);
  }
  // A thin rule under the icon.
  if (tall && count > 3.0 && shape < 2.5) ink = max(ink, smoothstep(px, 0.0, abs(at - 1.0) * pitch - 0.02) * step(abs(cross_), shortSide * 0.3));

  float border = signOutline(p, h, shape);
  if (border > 0.0) discard;
  float dirt = 0.82 + 0.18 * cityNoise(p * 2.3 + seed) - 0.12 * cityNoise(vec2(p.x * 9.0 + seed, p.y * 0.6));
  // One sign in ten has a bad ballast and stutters in bursts. Another one in ten is partly dead.
  float bad = step(0.9, cityHash(vec2(seed, 5.0)));
  float burst = step(0.45, cityNoise(vec2(uTime * 0.9, seed)));
  float flicker = 1.0 - bad * burst * 0.85 * step(0.55, cityHash(vec2(floor(uTime * 13.0), seed)));
  float worn = step(0.9, cityHash(vec2(seed, 9.0)));
  float deadHalf = worn * step(cityHash(vec2(seed, 11.0)) * 0.5 + 0.25, along / longSide);
  float deadGlyph = worn * step(0.45, cityHash(vec2(index, seed + 13.0)));
  if (build < 0.5) {
    // Tubes behind a diffuser: a little brighter in the middle.
    float tubes = 0.86 + 0.14 * cos(cross_ / shortSide * 6.0) + 0.05 * cos(along * 5.0);
    float panel = smoothstep(px, -px, border + 0.05);
    vec3 glass = tint * tubes * dirt;
    signAlbedo = mix(vec3(0.03), mix(tint * 0.55, vec3(0.035), ink), panel);
    signEmissive = glass * panel * mix(1.0, 0.045, ink) * power * flicker * (1.0 - 0.93 * deadHalf) * 2.3;
  } else {
    float line = smoothstep(px + 0.018, 0.018, abs(border + shortSide * 0.075));
    float glowing = max(line * (1.0 - 0.9 * deadHalf), ink * (1.0 - 0.92 * deadGlyph));
    float halo = exp(-abs(border + shortSide * 0.075) * 9.0);
    signAlbedo = mix(tint * 0.09 + 0.012, tint * 0.6, glowing);
    signEmissive = tint * (glowing * 3.6 + halo * 0.12 + 0.05) * power * flicker * step(border, 0.0);
  }
}
`;

const VERTEX = /* glsl */ `
attribute vec4 aSignColor;
attribute vec4 aSign;
varying vec3 vSignPos;
flat varying vec3 vSignSize;
flat varying vec3 vSignNormal;
flat varying vec4 vSignColor;
flat varying vec4 vSign;
`;

const VERTEX_MAIN = /* glsl */ `
vSignPos = position;
vSignSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vSignNormal = normal;
vSignColor = aSignColor;
vSign = aSign;
`;

/** At stage 1 the signs are still pale, unlit boards. */
export function signExtension(glyphs: Texture, look: 'clay' | 'pbr'): SurfaceExtension {
  return {
    key: `city-sign-${look}`,
    patch(shader) {
      shader.uniforms['uGlyphs'] = { value: glyphs };
      shader.vertexShader = VERTEX + around(shader.vertexShader, 'begin_vertex', '', VERTEX_MAIN);
      let fragment = around(shader.fragmentShader, 'map_fragment', `signFace();\n${look === 'pbr' ? 'diffuseColor.rgb = signAlbedo;' : 'diffuseColor.rgb = mix(vec3(0.42, 0.44, 0.45), signAlbedo, 0.3);'}`);
      fragment = around(fragment, 'emissivemap_fragment', look === 'pbr' ? 'totalEmissiveRadiance = signEmissive;' : '');
      shader.fragmentShader = `${CITY_NOISE}\n${FRAGMENT}\n${fragment}`;
    },
  };
}
