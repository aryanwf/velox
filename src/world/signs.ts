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

function icon(g: CanvasRenderingContext2D, i: number, rng: Rng): void {
  switch (i % 8) {
    case 0: // crescent
      g.beginPath();
      g.arc(0, 0, 40, 0.35 * Math.PI, 1.65 * Math.PI);
      g.arc(22, 0, 30, 1.45 * Math.PI, 0.55 * Math.PI, true);
      g.fill();
      break;
    case 1: // spiral
      g.beginPath();
      for (let a = 0; a < 5 * Math.PI; a += 0.2) g.lineTo(Math.cos(a) * a * 2.7, Math.sin(a) * a * 2.7);
      g.stroke();
      break;
    case 2: // rings
      g.lineWidth = 8;
      for (const r of [12, 26, 41]) arc(g, 0, 0, r, 0, 2);
      break;
    case 3: // open ring with a dot
      arc(g, 0, 0, 38, 0.2, 1.7);
      g.beginPath();
      g.arc(0, 0, 13, 0, 7);
      g.fill();
      break;
    case 4: // steps
      line(g, -40, 30, -14, 30, -14, 4, 12, 4, 12, -24, 40, -24);
      break;
    case 5: // eye
      arc(g, 0, 22, 44, 1.2, 1.8);
      arc(g, 0, -22, 44, 0.2, 0.8);
      g.beginPath();
      g.arc(0, 0, 11, 0, 7);
      g.fill();
      break;
    case 6: // drop
      g.beginPath();
      g.arc(0, 12, 28, -0.15 * Math.PI, 1.15 * Math.PI);
      g.lineTo(0, -42);
      g.closePath();
      g.stroke();
      break;
    default: { // rays
      const n = 5 + rng.int(4);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        line(g, Math.cos(a) * 16, Math.sin(a) * 16, Math.cos(a) * 41, Math.sin(a) * 41);
      }
    }
  }
}

function letter(g: CanvasRenderingContext2D, rng: Rng): void {
  const flip = rng.chance(0.5) ? -1 : 1;
  g.scale(flip, 1);
  const x = rng.pick([-24, -14, 0]);
  switch (rng.int(5)) {
    case 0:
      line(g, x, -40, x, 38);
      break;
    case 1:
      line(g, x, -40, x, 20);
      arc(g, x + 18, 20, 18, 0.4, 1);
      break;
    case 2:
      line(g, -30, -36, 28, -36, 28, 6);
      break;
    case 3:
      arc(g, 0, 8, 28, 0.9, 2.1);
      break;
    default:
      line(g, -30, 34, 0, -36, 24, 10);
  }
  const extra = 1 + rng.int(2);
  for (let i = 0; i < extra; i++) {
    const y = rng.pick([-22, -4, 14, 32]);
    switch (rng.int(6)) {
      case 0:
        line(g, -30, y, 30, y);
        break;
      case 1:
        line(g, x, y, 32, y - 14);
        break;
      case 2:
        arc(g, 20, 20, 14, 0, 2);
        break;
      case 3:
        line(g, 28, y - 12, 28, 38, 10, 38);
        break;
      case 4:
        arc(g, 10, -16, 20, 1, 1.9);
        break;
      default:
        g.beginPath();
        g.arc(28, y * 0.8, 8, 0, 7);
        g.fill();
    }
  }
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

/** An abstract advertising picture: a warm sky, a sun, ridges and one tall figure. */
vec3 signPicture(vec2 uv, float seed) {
  vec3 c = mix(vec3(1.0, 0.42, 0.12), vec3(0.42, 0.09, 0.05), smoothstep(0.1, 1.0, uv.y));
  vec2 sun = uv - vec2(0.3 + 0.4 * cityHash(vec2(seed, 1.0)), 0.62);
  c = mix(c, vec3(1.0, 0.8, 0.45), smoothstep(0.2, 0.19, length(sun * vec2(1.0, 1.25))));
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float ridge = 0.42 - 0.13 * k + 0.16 * cityNoise(vec2(uv.x * (3.0 + k * 2.0) + seed, k));
    c = mix(c, vec3(0.5, 0.13, 0.05) / (1.0 + k * 1.4), smoothstep(0.006, -0.006, uv.y - ridge));
  }
  float x = abs(uv.x - 0.62 + 0.03 * sin(uv.y * 9.0));
  float body = smoothstep(0.006, -0.006, x - 0.1 * smoothstep(0.78, 0.3, uv.y) - 0.02) * step(uv.y, 0.7);
  body = max(body, smoothstep(0.075, 0.07, length((uv - vec2(0.62, 0.74)) * vec2(1.0, 0.85))));
  return mix(c, vec3(0.03, 0.02, 0.03), body);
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
  float power = vSignColor.a;
  vec3 tint = vSignColor.rgb;
  float px = max(fwidth(p.x), fwidth(p.y));
  signAlbedo = vec3(0.03);
  signEmissive = vec3(0.0);
  bool face = abs(n.y) < 0.5 && width > 0.45;
  if (!face) {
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
  float margin = shortSide * 0.16;
  float count = max(1.0, floor((longSide - 2.0 * margin) / (shortSide * 0.78)));
  float pitch = (longSide - 2.0 * margin) / count;
  float at = (along - margin) / pitch;
  float index = floor(at);
  float ink = 0.0;
  vec2 local = vec2(fract(at) - 0.5, cross_ / pitch);
  // Atlas gradients come from the continuous position, so cell borders do not break mipmapping.
  vec2 uvPixel = vec2(px) / pitch * ${(1 / CELLS).toFixed(4)};
  if (index >= 0.0 && index < count && abs(local.y) < 0.5) {
    vec4 k = cityHash4(vec2(index + 1.0, seed));
    vec2 cellUv = tall ? vec2(local.y, -local.x) : vec2(local.x, local.y);
    float id = index < 0.5 ? floor(k.x * ${ICONS}.0) : ${ICONS}.0 + floor(k.x * ${CELLS * CELLS - ICONS}.0);
    vec2 cell = vec2(mod(id, ${CELLS}.0), ${CELLS - 1}.0 - floor(id / ${CELLS}.0));
    vec2 uv = (cell + 0.5 + cellUv * 0.98) / ${CELLS}.0;
    ink = textureGrad(uGlyphs, uv, vec2(uvPixel.x, 0.0), vec2(0.0, uvPixel.y)).r;
    ink = smoothstep(0.3, 0.6, ink);
    // A thin rule under the icon.
  }
  if (tall && count > 3.0) ink = max(ink, smoothstep(px, 0.0, abs(at - 1.0) * pitch - 0.02) * step(abs(cross_), shortSide * 0.3));

  float border = signBox(p, h, shortSide * 0.06);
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
