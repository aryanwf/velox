import {
  Color,
  CustomBlending,
  HalfFloatType,
  Matrix4,
  OneFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { LightEmitter } from '../core/lights';
import type { MapEnvironment } from '../core/environment';
import type { GameContext } from '../core/types';
import { drawnGlsl, DrawnPart, scaledSize, type Size } from './drawnSize';
import { selectFaded, type PooledLight } from './lightPool';
import { FULLSCREEN_VERTEX } from './postShaders';

const MAX_LIGHTS = 32;
/** Light that has bounced around in fog loses some of its colour. */
const WHITE = new Color(1, 1, 1);
/** What the city's lamps make of the haze between them: silver-blue. In linear light. */
export const STREET_GLOW: Readonly<Color> = new Color(0.39, 0.51, 0.65);

/**
 * Light scattered towards the camera, with the share of the background that still gets through in alpha.
 *
 * Each lamp is integrated over the angle it is seen at along the ray. In that variable the 1/r² peak disappears
 * and four fixed Gauss points are enough, so there is no noise to hide and nothing that shimmers.
 * The haze itself is two exponential height layers, which have an exact solution.
 */
const SCATTER_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 uUvToWorld;
uniform vec3 uCamera;
uniform int uCount;
/** xyz position, w 1 for a lamp that shines down, 0 for a sign that shines all around. */
uniform vec4 uLight[${MAX_LIGHTS}];
uniform vec3 uLightColor[${MAX_LIGHTS}];
uniform float uScatter;
uniform float uHaze;
uniform float uMist;
uniform vec3 uGlow;
uniform vec3 uGlowHigh;
/** Colour of the haze towards the sun, and where the sun is. All zero without one. */
uniform vec3 uGlowSun;
uniform vec2 uGlowShape;
uniform vec3 uSunDirection;
/** Slow, tileable noise; borrowed from the puddles. */
uniform sampler2D uNoise;
uniform float uTime;
uniform vec2 uNudge;
${drawnGlsl()}
const float REACH = 17.0;

/** Metres of full-density haze between t0 and t1 for a layer that thins out with height. */
float layer(float y, float dy, float from, float to, float height) {
  to = max(from, to);
  float k = dy / height;
  float start = exp(-max(y + dy * from, 0.0) / height);
  float x = k * (to - from);
  return start * (abs(x) < 0.001 ? to - from : (1.0 - exp(-x)) / k);
}

/** Banks of thicker and thinner haze that drift down the street. */
float bank(vec3 dir, float t) {
  vec3 p = uCamera + dir * t;
  float n = textureLod(uNoise, vec2(p.x + p.y * 1.7, p.z) / 128.0 + vec2(0.004, 0.0065) * uTime, 3.0).r;
  return mix(0.35, 1.75, n);
}

void main() {
  float depth = texture2D(tDepth, inUse(vUv + uNudge)).r;
  vec4 world = uUvToWorld * vec4(vUv, depth, 1.0);
  vec3 ray = world.xyz / world.w - uCamera;
  float end = length(ray);
  vec3 dir = ray / end;
  end = min(end, 600.0);
  // The mirror camera is below the road; its rays only count from where they come out.
  float start = uCamera.y < 0.0 ? min(-uCamera.y / max(dir.y, 0.0001), end) : 0.0;

  float hazeStart = max(start, min(16.0, end));
  float haze = uHaze * layer(uCamera.y, dir.y, hazeStart, end, 9.0) + uMist * layer(uCamera.y, dir.y, hazeStart, min(end, 160.0), 0.9);
  haze *= 0.3 * bank(dir, min(end, 22.0)) + 0.4 * bank(dir, min(end, 55.0)) + 0.3 * bank(dir, min(end, 110.0));
  float through = exp(-haze);
  vec3 glow = mix(uGlow, uGlowHigh, smoothstep(0.02, 0.26, dir.y));
  if (uGlowSun.r > 0.0) glow = mix(glow, uGlowSun, uGlowShape.x * pow(max(dot(dir, uSunDirection), 0.0), uGlowShape.y));
  vec3 light = glow * (1.0 - through);

  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uCount) break;
    vec3 q = uCamera - uLight[i].xyz;
    float b = dot(dir, q);
    float h2 = max(dot(q, q) - b * b, 0.0) + 0.12;
    if (h2 > REACH * REACH) continue;
    float h = sqrt(h2);
    float a0 = atan((start + b) / h);
    float a1 = atan((end + b) / h);
    float mid = 0.5 * (a0 + a1);
    float span = 0.5 * (a1 - a0);
    float sum = 0.0;
    for (int n = 0; n < 4; n++) {
      float node = n == 0 ? -0.8611 : n == 1 ? -0.34 : n == 2 ? 0.34 : 0.8611;
      float weight = n == 0 || n == 3 ? 0.3479 : 0.6521;
      float t = h * tan(mid + span * node) - b;
      vec3 p = dir * t + q;
      float r = sqrt(dot(p, p) + 0.12);
      float window = clamp(1.0 - r * r / (REACH * REACH), 0.0, 1.0);
      float cone = mix(1.0, 0.12 + 1.5 * smoothstep(0.3, 0.95, -p.y / r), uLight[i].w);
      sum += weight * cone * window * window * exp(-r * 0.16 - uHaze * 0.6 * t);
    }
    light += uLightColor[i] * (sum * span / h * uScatter);
  }
  gl_FragColor = vec4(light, through);
}
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tScatter;
uniform sampler2D tOcclusion;
uniform vec3 uShaftColor;
uniform vec2 uSmall;
uniform vec2 uNearFar;
uniform vec2 uNudge;
${drawnGlsl()}${drawnGlsl('Small')}
float metres(vec2 uv) {
  float d = texture2D(tDepth, inUse(uv + uNudge)).r;
  return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
}

void main() {
  // Of the four nearest low-resolution pixels, trust those at the same depth: edges stay sharp.
  vec2 p = vUv * uSmall - 0.5;
  vec2 base = floor(p);
  vec2 f = p - base;
  float here = metres(vUv);
  vec4 sum = vec4(0.0);
  float open_ = 0.0;
  float under = 0.0;
  float shaft = 0.0;
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1));
    vec2 uv = (base + o + 0.5) / uSmall;
    vec2 side = mix(1.0 - f, f, o);
    float w = (side.x * side.y + 0.001) / (0.02 + abs(metres(uv) - here) / here);
    sum += texture2D(tScatter, inUseSmall(uv)) * w;
    vec4 air = texture2D(tOcclusion, inUseSmall(uv));
    open_ += air.r * w;
    under += air.a * w;
    shaft += air.b * w;
    total += w;
  }
  sum /= total;
  // Also stops a single invalid pixel from spreading through the bloom.
  vec3 scene = clamp(texture2D(tScene, inUse(vUv)).rgb, 0.0, 200.0);
  // Things that shine by themselves are not shaded.
  float shine = smoothstep(0.5, 1.5, max(scene.r, max(scene.g, scene.b)));
  // Under a car it is dark, however brightly the road around it is lit.
  scene *= mix(open_ / total, 1.0, shine) * under / total;
  gl_FragColor = vec4(scene * sum.a + sum.rgb + uShaftColor * shaft / total, 1.0);
}
`;

export interface Haze {
  /** Fraction of light lost per metre at road level. */
  readonly haze: number;
  /** The same for the thin layer lying on the road. */
  readonly mist: number;
  /** Brightness of the cone around each emitter. */
  readonly scatter: number;
}

const LAMP_AT = new Vector3();

export class Volumetrics {
  private readonly main = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly mirror = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly quad = new FullScreenQuad();
  private readonly candidates: LightEmitter[] = [];
  private readonly selected: PooledLight[] = [];
  /** The parts in use: of the scene, of the half-size buffer for it, and of the one for the mirror. */
  private readonly scene = new DrawnPart();
  private readonly half = new DrawnPart();
  private readonly halfMirror = new DrawnPart();
  /** The mirror has buffers of exactly its size. */
  private readonly whole = new DrawnPart();
  private readonly scatter = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: SCATTER_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDepth: { value: null },
      uUvToWorld: { value: new Matrix4() },
      uCamera: { value: new Vector3() },
      uCount: { value: 0 },
      uLight: { value: Array.from({ length: MAX_LIGHTS }, () => new Vector4()) },
      uLightColor: { value: Array.from({ length: MAX_LIGHTS }, () => new Color()) },
      uScatter: { value: 0 },
      uHaze: { value: 0 },
      uMist: { value: 0 },
      uNoise: { value: null },
      uTime: { value: 0 },
      uGlow: { value: STREET_GLOW.clone() },
      uGlowHigh: { value: new Color(0.045, 0.05, 0.088) },
      uGlowSun: { value: new Color(0, 0, 0) },
      uSunDirection: { value: new Vector3() },
      uGlowShape: { value: new Vector2(1, 5) },
      uShare: { value: new Vector2() },
      uLast: { value: new Vector2() },
      uNudge: { value: new Vector2() },
    },
  });
  private readonly composite = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tDepth: { value: null },
      tScatter: { value: null },
      tOcclusion: { value: null },
      uShaftColor: { value: new Color(0) },
      uSmall: { value: this.half.size },
      uNearFar: { value: new Vector2() },
      uShare: this.scene.share,
      uLast: this.scene.last,
      uNudge: this.scene.nudge,
      uShareSmall: this.half.share,
      uLastSmall: this.half.last,
    },
  });
  /** Adds the scattering straight onto the mirror image, which is blurred by the road anyway. */
  private readonly blend = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tScatter;
      ${drawnGlsl()}
      void main() { gl_FragColor = texture2D(tScatter, inUse(vUv)); }
    `,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: SrcAlphaFactor,
    uniforms: { tScatter: { value: null }, uShare: this.halfMirror.share, uLast: this.halfMirror.last },
  });

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
  ) {
    this.scatter.uniforms['uNoise'] = ctx.uniforms.uPuddleMap;
    this.scatter.uniforms['uTime'] = ctx.uniforms.uTime;
  }

  setSize(drawn: Size, full: Size, drawnMirror: Size, fullMirror: Size): void {
    this.scene.set(drawn, full);
    this.half.set(scaledSize(drawn, 0.5), scaledSize(full, 0.5), this.main);
    this.halfMirror.set(scaledSize(drawnMirror, 0.5), scaledSize(fullMirror, 0.5), this.mirror);
  }

  /** Once per stage, before the two calls below. */
  prepare(look: Haze, map: MapEnvironment | null = null): void {
    const { camera, lights, quality, space } = this.ctx;
    const u = this.scatter.uniforms as Record<string, { value: any }>;
    selectFaded(lights, camera.position, Math.min(MAX_LIGHTS, quality.maxVolumetricLights), this.candidates, this.selected, true);
    u['uCount']!.value = this.selected.length;
    this.selected.forEach(({ emitter: e, weight }, i) => {
      LAMP_AT.copy(e.position);
      space.place(LAMP_AT);
      (u['uLight']!.value[i] as Vector4).set(LAMP_AT.x, LAMP_AT.y, LAMP_AT.z, e.kind === 'lamp' ? 1 : 0);
      (u['uLightColor']!.value[i] as Color).copy(e.color).lerp(WHITE, 0.35).multiplyScalar(e.intensity * e.volumetric * weight);
    });
    if (map && !map.haze) {
      (u['uGlow']!.value as Color).copy(map.fog.color);
      (u['uGlowHigh']!.value as Color).copy(map.fog.color);
      (u['uGlowSun']!.value as Color).copy(map.fog.sunColor);
      (u['uSunDirection']!.value as Vector3).copy(map.sun.direction);
      // Strength and sharpness. By day the glow leaves the mountains their shape; the moon keeps its own.
      (u['uGlowShape']!.value as Vector2).set(0.8 + 0.2 * map.night, 6 - map.night);
      (this.composite.uniforms['uShaftColor']!.value as Color).copy(map.sun.color).multiplyScalar(map.sun.intensity);
    }
    // A map without haze of its own gets its fog drawn here, where it can take the colour of the sun.
    const { haze, mist, scatter } = map ? (map.haze ?? { haze: map.fog.density, mist: map.fog.density, scatter: look.scatter }) : look;
    u['uScatter']!.value = scatter;
    u['uHaze']!.value = haze;
    u['uMist']!.value = mist;
  }

  addToMirror(target: WebGLRenderTarget, uvToWorld: Matrix4, camera: Vector3): void {
    this.solve(this.mirror, this.whole, target.depthTexture, uvToWorld, camera);
    this.blend.uniforms['tScatter']!.value = this.mirror.texture;
    this.draw(this.blend, target);
  }

  apply(scene: WebGLRenderTarget, occlusion: Texture, uvToWorld: Matrix4, output: WebGLRenderTarget): void {
    const { camera } = this.ctx;
    this.solve(this.main, this.scene, scene.depthTexture, uvToWorld, camera.position);
    const c = this.composite.uniforms as Record<string, { value: any }>;
    c['tScene']!.value = scene.texture;
    c['tDepth']!.value = scene.depthTexture;
    c['tScatter']!.value = this.main.texture;
    c['tOcclusion']!.value = occlusion;
    (c['uNearFar']!.value as Vector2).set(camera.near, camera.far);
    this.draw(this.composite, output);
  }

  private solve(target: WebGLRenderTarget, part: DrawnPart, depth: Texture | null, uvToWorld: Matrix4, camera: Vector3): void {
    const u = this.scatter.uniforms as Record<string, { value: any }>;
    (u['uShare']!.value as Vector2).copy(part.share.value);
    (u['uLast']!.value as Vector2).copy(part.last.value);
    (u['uNudge']!.value as Vector2).copy(part.nudge.value);
    u['tDepth']!.value = depth;
    (u['uUvToWorld']!.value as Matrix4).copy(uvToWorld);
    (u['uCamera']!.value as Vector3).copy(camera);
    this.draw(this.scatter, target);
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget): void {
    this.quad.material = material;
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.autoClear = autoClear;
  }
}
