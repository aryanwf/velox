import { HalfFloatType, Matrix4, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { VehicleModelId } from '../core/vehicleConfig';
import type { FrameInfo, GameContext } from '../core/types';
import { drawnGlsl, DrawnPart, type Size } from './drawnSize';
import { FULLSCREEN_VERTEX } from './postShaders';

interface Glass {
  /** Height and place along the car of the lower and the upper edge, and half the width there. From ROOF in tools/blender. */
  readonly foot: readonly [y: number, z: number, half: number];
  readonly top: readonly [y: number, z: number, half: number];
}

/** A car that is missing here gets no rain on the glass. */
export const GLASS: Partial<Record<VehicleModelId, Glass>> = {
  h7: { foot: [0.842, -1.01, 0.519], top: [1.112, -0.28, 0.406] },
  hatch: { foot: [0.958, -0.68, 0.6], top: [1.348, -0.13, 0.51] },
  muscle: { foot: [0.962, -0.6, 0.63], top: [1.28, -0.03, 0.514] },
  rally: { foot: [0.952, -0.72, 0.622], top: [1.35, -0.08, 0.525] },
  gt: { foot: [0.9, -0.58, 0.605], top: [1.218, 0.06, 0.495] },
  hyper: { foot: [0.775, -0.84, 0.55], top: [1.052, -0.12, 0.428] },
};

/** Seconds from one start of the wipers to the next, by amount of rain, and seconds that one sweep there and back takes. */
const pauseFor = (rain: number) => (rain < 0.7 ? 3.6 : rain < 1.3 ? 1.35 : 1.05);
const SWEEP = 1.05;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform mat4 uUvToWorld;
uniform mat4 uToCar;
uniform vec3 uEye;
uniform float uAspect;
/** Along the car: height and z of the foot and the top of the glass. */
uniform vec4 uEdges;
uniform vec2 uHalf;
uniform float uTime;
/** Metres driven: at speed the wind moves the drops, and distance is speed that a still picture knows as well. */
uniform float uDriven;
uniform float uSpeed;
uniform float uRain;
/** Seconds since the sweep began, seconds of a sweep, seconds between two. */
uniform vec3 uWiper;

uniform vec3 uCamera;
${drawnGlsl()}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** One drop: slope of its surface in xy, how much of the pixel it covers in z. q is 1 at the rim. */
vec3 bead(vec2 q) {
  float d = dot(q, q);
  if (d >= 1.0) return vec3(0.0);
  return vec3(q * (0.35 + 0.65 * d), smoothstep(1.0, 0.72, d));
}

/** Drops that stay where they fell. wait is the time since the wiper cleared this place. */
vec3 resting(vec2 p, float cell, float wait) {
  vec2 id = floor(p / cell);
  float a = hash(id + cell * 91.0);
  float b = hash(id + 7.7);
  float size = 0.5 * cell * (0.25 + 0.65 * b * b);
  vec2 at = (id + 0.5 + (vec2(hash(id + 3.1), hash(id + 5.3)) - 0.5) * 0.55) * cell;
  float born = a * 7.5 / max(uRain, 0.2);
  float grown = smoothstep(born, born + 0.12, wait);
  if (grown <= 0.0) return vec3(0.0);
  vec2 q = (p - at) / (size * grown);
  // Not quite round: water clings to the glass.
  q *= 1.0 + 0.18 * vec2(sin(q.y * 2.0 + a * 40.0), cos(q.x * 2.0 + b * 40.0));
  return bead(q);
}

/** Drops that run, each with a trail of small beads. way is how far this layer has moved up the glass. */
vec3 running(vec2 p, vec2 cell, float way, float wait) {
  float column = floor(p.x / cell.x);
  float lane = hash(vec2(column, 1.7 + cell.x * 50.0));
  // Every lane at its own pace, in jerks.
  float moved = way * (0.6 + 0.8 * lane);
  moved += 0.018 * sin(moved * 60.0 + lane * 40.0);
  float y = p.y - moved + lane * 9.0;
  float row = floor(y / cell.y);
  float seed = hash(vec2(column, row));
  if (seed > 0.35 + 0.4 * uRain) return vec3(0.0);
  float sway = 0.22 * cell.x * (sin(p.y * 38.0 + seed * 30.0) + 0.5 * sin(p.y * 90.0 + lane * 50.0));
  float x = p.x - (column + 0.5 + 0.35 * (hash(vec2(row, column)) - 0.5)) * cell.x - sway;
  float toward = way < 0.0 ? -1.0 : 1.0;
  // 0 at the head of the drop, growing along the trail behind it.
  float behind = (0.8 * cell.y - (toward > 0.0 ? y - row * cell.y : cell.y - (y - row * cell.y)));
  float size = 0.0036 + 0.0032 * seed;
  vec3 head = bead(vec2(x, behind) / vec2(size, size * (1.25 + 0.02 * uSpeed)));
  head.y *= -toward;
  float length_ = 0.62 * cell.y;
  if (behind > size && behind < length_) {
    float thin = 1.0 - behind / length_;
    float trail = smoothstep(size * 0.55 * thin + 0.0003, 0.0, abs(x)) * thin * 0.45;
    vec3 wet = vec3(clamp(x / (size * 0.6), -1.0, 1.0) * 0.6, 0.0, trail);
    if (wet.z > head.z) head = wet;
  }
  return head * smoothstep(0.05, 0.3, wait);
}

vec3 over(vec3 a, vec3 b) { return a.z > b.z ? a : b; }

/** Where a wiper stands: 0 is flat along the foot of the glass. */
float swing(float t) { return t < uWiper.y ? 0.5 - 0.5 * cos(6.28318 * t / uWiper.y) : 0.0; }

/** Seconds since a wiper last passed this angle, 0..1 of its sweep. */
float since(float angle) {
  float first = acos(1.0 - 2.0 * clamp(angle, 0.0, 1.0)) / 6.28318 * uWiper.y;
  float second = uWiper.y - first;
  float t = uWiper.x;
  return t > second ? t - second : t > first ? t - first : t + uWiper.z - second;
}

void main() {
  vec4 color = texture2D(tColor, inUse(vUv));
  gl_FragColor = color;
  vec4 far = uUvToWorld * vec4(vUv, 1.0, 1.0);
  vec3 dir = normalize(mat3(uToCar) * (far.xyz / far.w - uCamera));
  vec2 foot = uEdges.xy;
  vec2 rise = uEdges.zw - foot;
  float height = length(rise);
  rise /= height;
  vec3 normal = vec3(0.0, -rise.y, rise.x);
  float facing = dot(dir, normal);
  if (abs(facing) < 0.001) return;
  float reach = dot(vec3(0.0, foot) - uEye, normal) / facing;
  if (reach <= 0.0) return;
  vec3 hit = uEye + dir * reach;
  vec2 p = vec2(hit.x, dot(hit.yz - foot, rise));
  float half_ = mix(uHalf.x, uHalf.y, p.y / height);
  if (p.y < 0.0 || p.y > height * 0.97 || abs(p.x) > half_) return;
  // The dashboard, the pillars and the wheel are nearer than the glass, and the roof lining lies against it.
  vec4 seen = uUvToWorld * vec4(vUv, texture2D(tDepth, inUse(vUv)).r, 1.0);
  if (distance(seen.xyz / seen.w, uCamera) < reach + 0.05) return;

  // Two wipers side by side, sweeping the same way.
  float wait = 8.0;
  float blade = 0.0;
  float now = swing(uWiper.x);
  for (int i = 0; i < 2; i++) {
    vec2 pivot = vec2(uHalf.x * (i == 0 ? -0.80 : 0.02), -0.035);
    // Long enough to clear the glass above the driver's eyes.
    float arm = min(height * 0.93, uHalf.x * (i == 0 ? 1.42 : 1.3));
    vec2 d = p - pivot;
    float r = length(d);
    float angle = (atan(d.y, d.x) - 0.10) / 1.75;
    if (r > 0.22 * arm && r < arm && angle > 0.0 && angle < 1.0) wait = min(wait, since(angle));
    float at = 0.10 + 1.75 * now;
    vec2 along = vec2(cos(at), sin(at));
    float l = dot(d, along);
    float off = abs(d.x * along.y - d.y * along.x);
    float thick = l > 0.22 * arm ? 0.0065 : 0.0042;
    if (l > 0.0 && l < arm) blade = max(blade, smoothstep(thick + 0.0015, thick - 0.0005, off));
  }

  float fast = smoothstep(6.0, 20.0, uSpeed);
  // The wind spreads the lanes towards the edges.
  vec2 fan = vec2(p.x / (1.0 + 0.55 * p.y / height), p.y);
  vec3 drop = resting(p, 0.020, wait);
  drop = over(drop, resting(p + 0.37, 0.0105, wait * 1.3));
  drop = over(drop, resting(p + 0.71, 0.0055, wait * 1.6) * vec3(1.0, 1.0, 0.8));
  if (fast < 1.0) drop = over(drop, running(p, vec2(0.052, 0.30), -uTime * 0.045, wait) * vec3(1.0, 1.0, 1.0 - fast));
  if (fast > 0.0) {
    drop = over(drop, running(fan, vec2(0.036, 0.24), uDriven * 0.016, wait) * vec3(1.0, 1.0, fast));
    drop = over(drop, running(fan + 0.5, vec2(0.061, 0.33), uDriven * 0.011, wait) * vec3(1.0, 1.0, fast));
  }

  vec3 behind = color.rgb;
  // A thin film where the wiper has not been for a while: the lights bleed a little.
  float film = smoothstep(0.2, 3.0, wait) * min(uRain, 1.0);
  vec2 px = vec2(0.0028 / uAspect, 0.0028) * film;
  vec3 soft = 0.25 * (texture2D(tColor, inUse(vUv + px)).rgb + texture2D(tColor, inUse(vUv - px)).rgb
    + texture2D(tColor, inUse(vUv + vec2(px.x, -px.y))).rgb + texture2D(tColor, inUse(vUv + vec2(-px.x, px.y))).rgb);
  behind = mix(behind, soft, 0.7 * film);
  if (drop.z > 0.0) {
    // A drop is a tiny wide lens: it shows the street upside down.
    vec2 bent = vUv - drop.xy * vec2(0.11 / uAspect, 0.13);
    vec3 lens = texture2D(tColor, inUse(clamp(bent, 0.002, 0.998))).rgb;
    float rim = dot(drop.xy, drop.xy);
    behind = mix(behind, lens * (1.05 - 0.6 * smoothstep(0.35, 1.0, rim)), drop.z);
  }
  behind = mix(behind, behind * 0.05 + 0.002, blade);
  gl_FragColor = vec4(behind, color.a);
}
`;

/** Rain on the windscreen, seen from the driver's seat: drops that bend the picture behind them, and two wipers. */
export class Windscreen {
  playerModel: () => VehicleModelId = () => 'h7';
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly quad = new FullScreenQuad();
  private readonly part = new DrawnPart();
  private readonly toCar = new Matrix4();
  private readonly eye = new Vector3();
  private readonly material = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null }, tDepth: { value: null }, uUvToWorld: { value: null }, uToCar: { value: this.toCar }, uEye: { value: this.eye },
      uCamera: { value: null }, uAspect: { value: 1 }, uEdges: { value: new Vector4() }, uHalf: { value: new Vector2() }, uTime: { value: 0 },
      uDriven: { value: 0 }, uSpeed: { value: 0 }, uRain: { value: 0 }, uWiper: { value: new Vector3() },
      uShare: { value: new Vector2() }, uLast: { value: new Vector2() },
    },
  });

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
  ) {}

  setSize(drawn: Size, full: Size): void {
    this.part.set(drawn, full, this.target);
    (this.material.uniforms['uShare']!.value as Vector2).copy(this.part.share.value);
    (this.material.uniforms['uLast']!.value as Vector2).copy(this.part.last.value);
    this.material.uniforms['uAspect']!.value = drawn.width / drawn.height;
  }

  /** Builds the shader and the target before anyone first looks out in the rain. */
  warm(): void {
    // Any matrix and place will do; three.js cannot send an empty one.
    Object.assign(this.material.uniforms['uUvToWorld']!, { value: this.toCar });
    Object.assign(this.material.uniforms['uCamera']!, { value: this.eye });
    this.quad.material = this.material;
    this.renderer.setRenderTarget(this.target);
    this.quad.render(this.renderer);
  }

  /** Whether the camera sits behind the glass. Also places the glass for apply(). */
  inside(): boolean {
    const hero = this.ctx.scene.getObjectByName('hero');
    const glass = GLASS[this.playerModel()];
    if (!hero || !glass) return false;
    this.toCar.copy(hero.matrixWorld).invert();
    const { x, y, z } = this.eye.setFromMatrixPosition(this.ctx.camera.matrixWorld).applyMatrix4(this.toCar);
    const { foot, top } = glass;
    // Under the roof, and behind the line of the glass.
    const line = foot[1] + ((y - foot[0]) * (top[1] - foot[1])) / (top[0] - foot[0]);
    return Math.abs(x) < foot[2] && y > foot[0] - 0.3 && y < top[0] + 0.15 && z > line && z < top[1] + 1.2;
  }

  /** Call after inside(). Returns the picture with rain on the glass. */
  apply(color: Texture, depth: Texture | null, uvToWorld: Matrix4, frame: FrameInfo, rain: number): WebGLRenderTarget {
    const { foot, top } = GLASS[this.playerModel()]!;
    const u = this.material.uniforms as Record<string, { value: any }>;
    const { player } = frame.sim;
    const every = pauseFor(rain);
    u['tColor']!.value = color;
    u['tDepth']!.value = depth;
    u['uUvToWorld']!.value = uvToWorld;
    u['uCamera']!.value = this.ctx.camera.position;
    (u['uEdges']!.value as Vector4).set(foot[0], foot[1], top[0], top[1]);
    (u['uHalf']!.value as Vector2).set(foot[2], top[2]);
    // Both repeat far away, so that floats stay exact on a long drive.
    u['uTime']!.value = frame.time % 2000;
    u['uDriven']!.value = player.s % 4096;
    u['uSpeed']!.value = Math.abs(player.speed);
    u['uRain']!.value = rain;
    (u['uWiper']!.value as Vector3).set(frame.time % every, SWEEP, every);
    this.quad.material = this.material;
    this.renderer.setRenderTarget(this.target);
    this.quad.render(this.renderer);
    return this.target;
  }
}
