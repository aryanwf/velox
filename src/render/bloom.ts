import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { drawnGlsl, DrawnPart, type Size } from './drawnSize';
import { FULLSCREEN_VERTEX } from './postShaders';

/** Share of each level, from the tight glow at half resolution to the halo that spans much of the screen. */
export const BLOOM_TIGHT = [0.2, 0.12, 0.07, 0.035, 0.015, 0.006] as const;
export const BLOOM_WIDE = [0.13, 0.11, 0.1, 0.09, 0.08, 0.06] as const;

const DOWN_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSource;
uniform vec2 uTexel;
/** Left and right edge of this half of a wipe, so that the other stage does not glow into it. */
uniform vec2 uClamp;
uniform float uThreshold;
${drawnGlsl()}
vec3 tap(float x, float y) {
  vec2 uv = vUv + vec2(x, y) * uTexel;
  uv.x = clamp(uv.x, uClamp.x, uClamp.y);
  return min(texture2D(tSource, inUse(uv)).rgb, vec3(64.0));
}

vec3 prefilter(vec3 c) {
  float peak = max(c.r, max(c.g, c.b));
  float over = max(peak - uThreshold, 0.0);
  return c * (over * over / (over + 0.4)) / max(peak, 0.0001);
}

void main() {
  vec3 a = tap(-2.0, 2.0), b = tap(0.0, 2.0), c = tap(2.0, 2.0);
  vec3 d = tap(-2.0, 0.0), e = tap(0.0, 0.0), f = tap(2.0, 0.0);
  vec3 g = tap(-2.0, -2.0), h = tap(0.0, -2.0), i = tap(2.0, -2.0);
  vec3 inner = (tap(-1.0, 1.0) + tap(1.0, 1.0) + tap(-1.0, -1.0) + tap(1.0, -1.0)) * 0.25;
  if (uThreshold > 0.0) {
    // Weighting each block by its inverse brightness keeps single hot pixels from flickering.
    vec3 blocks[5];
    blocks[0] = prefilter(inner);
    blocks[1] = prefilter((a + b + d + e) * 0.25);
    blocks[2] = prefilter((b + c + e + f) * 0.25);
    blocks[3] = prefilter((d + e + g + h) * 0.25);
    blocks[4] = prefilter((e + f + h + i) * 0.25);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int n = 0; n < 5; n++) {
      float w = (n == 0 ? 0.5 : 0.125) / (1.0 + 0.25 * max(blocks[n].r, max(blocks[n].g, blocks[n].b)));
      sum += blocks[n] * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total, 1.0);
  } else {
    gl_FragColor = vec4(inner * 0.5 + e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625, 1.0);
  }
}
`;

const UP_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tLevel;
uniform sampler2D tSmaller;
uniform vec2 uTexel;
uniform float uLevel;
uniform float uSmaller;
${drawnGlsl()}${drawnGlsl('Smaller')}
vec3 tap(float x, float y) { return texture2D(tSmaller, inUseSmaller(vUv + vec2(x, y) * uTexel)).rgb; }
void main() {
  vec3 wide = 4.0 * tap(0.0, 0.0)
    + 2.0 * (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0))
    + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(texture2D(tLevel, inUse(vUv)).rgb * uLevel + wide * uSmaller / 16.0, 1.0);
}
`;

/** Progressive down- and upsampling. The result is meant to be added to the scene as it is. */
export class Bloom {
  private readonly down = BLOOM_TIGHT.map(() => target());
  private readonly up = BLOOM_TIGHT.slice(1).map(() => target());
  private readonly quad = new FullScreenQuad();
  /** The part of the picture that the first level reads, and of each level that is drawn into. */
  private readonly source = new DrawnPart();
  private readonly levels = BLOOM_TIGHT.map(() => new DrawnPart());
  private readonly downMaterial = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: DOWN_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tSource: { value: null },
      uTexel: { value: new Vector2() },
      uClamp: { value: new Vector2(0, 1) },
      uThreshold: { value: 0 },
      uShare: { value: new Vector2() },
      uLast: { value: new Vector2() },
    },
  });
  private readonly upMaterial = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: UP_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tLevel: { value: null },
      tSmaller: { value: null },
      uTexel: { value: new Vector2() },
      uLevel: { value: 1 },
      uSmaller: { value: 1 },
      uShare: { value: new Vector2() },
      uLast: { value: new Vector2() },
      uShareSmaller: { value: new Vector2() },
      uLastSmaller: { value: new Vector2() },
    },
  });

  setSize(drawn: Size, full: Size): void {
    this.source.set(drawn, full);
    const level = ({ width, height }: Size, i: number) => ({ width: Math.max(1, width >> (i + 1)), height: Math.max(1, height >> (i + 1)) });
    this.levels.forEach((part, i) => part.set(level(drawn, i), level(full, i), this.down[i]!, ...this.up.slice(i, i + 1)));
  }

  /** The part of the result that is drawn. */
  get result(): DrawnPart {
    return this.levels[0]!;
  }

  /** `left` and `right` bound the slice being drawn, 0..1. */
  render(renderer: WebGLRenderer, scene: Texture, left: number, right: number, weights: readonly number[]): Texture {
    const d = this.downMaterial.uniforms as Record<string, { value: any }>;
    this.quad.material = this.downMaterial;
    this.down.forEach((level, i) => {
      const from = this.down[i - 1];
      d['tSource']!.value = from ? from.texture : scene;
      const part = from ? this.levels[i - 1]! : this.source;
      (d['uTexel']!.value as Vector2).set(1 / part.size.x, 1 / part.size.y);
      (d['uShare']!.value as Vector2).copy(part.share.value);
      (d['uLast']!.value as Vector2).copy(part.last.value);
      const half = 0.5 / this.source.size.x;
      if (from) (d['uClamp']!.value as Vector2).set(0, 1);
      else (d['uClamp']!.value as Vector2).set(left + half, Math.max(left + half, right - half));
      d['uThreshold']!.value = from ? 0 : 0.8;
      renderer.setRenderTarget(level);
      this.quad.render(renderer);
    });
    const u = this.upMaterial.uniforms as Record<string, { value: any }>;
    this.quad.material = this.upMaterial;
    for (let i = this.up.length - 1; i >= 0; i--) {
      const smallest = i === this.up.length - 1;
      const smaller = smallest ? this.down[i + 1]! : this.up[i + 1]!;
      u['tLevel']!.value = this.down[i]!.texture;
      u['tSmaller']!.value = smaller.texture;
      const part = this.levels[i + 1]!;
      (u['uTexel']!.value as Vector2).set(1 / part.size.x, 1 / part.size.y);
      (u['uShare']!.value as Vector2).copy(this.levels[i]!.share.value);
      (u['uLast']!.value as Vector2).copy(this.levels[i]!.last.value);
      (u['uShareSmaller']!.value as Vector2).copy(part.share.value);
      (u['uLastSmaller']!.value as Vector2).copy(part.last.value);
      u['uLevel']!.value = weights[i];
      u['uSmaller']!.value = smallest ? weights[i + 1] : 1;
      renderer.setRenderTarget(this.up[i]!);
      this.quad.render(renderer);
    }
    return this.up[0]!.texture;
  }
}

function target(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
}
