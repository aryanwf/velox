import { HalfFloatType, Matrix4, NearestFilter, RGFormat, ShaderMaterial, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { pictureStands, type FrameInfo, type GameContext } from '../core/types';
import { drawnGlsl, DrawnPart, type Size } from './drawnSize';
import { FULLSCREEN_VERTEX } from './postShaders';
import { ROAD_GLSL } from './surfaces';
import { MAX_VEHICLES, sideways, type VehicleBoxes } from './vehicleBoxes';

/**
 * How far each pixel moves on screen while the shutter is open. Everything is worked out from the simulation, not from
 * the previous frame, so a frozen frame is blurred like a live one. Pixels inside a vehicle's box move with it.
 */
const VELOCITY_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 uUvToWorld;
uniform mat4 uWorldToUv;
/** Camera travel while the shutter is open, and the shutter itself in seconds. */
uniform vec3 uTravel;
uniform float uShutter;
uniform vec2 uSize;
uniform float uBend;
uniform float uBendZ;
uniform float uWetness;
${drawnGlsl()}
${ROAD_GLSL}
uniform int uCount;
uniform vec4 uPlace[${MAX_VEHICLES}];
uniform vec4 uBox[${MAX_VEHICLES}];
uniform float uGroundY[${MAX_VEHICLES}];
/** w is the ground clearance: below it lies road or snow, not car. */
uniform vec4 uWheels[${MAX_VEHICLES}];

void main() {
  // The nearest of the neighbours owns the pixel, so that antialiased edges move with the object in front.
  vec2 px = 1.0 / uSize;
  float depth = texture2D(tDepth, inUse(vUv)).r;
  depth = min(depth, min(texture2D(tDepth, inUse(vUv + vec2(px.x, px.y))).r, texture2D(tDepth, inUse(vUv + vec2(-px.x, px.y))).r));
  depth = min(depth, min(texture2D(tDepth, inUse(vUv + vec2(px.x, -px.y))).r, texture2D(tDepth, inUse(vUv - px)).r));
  vec4 world = uUvToWorld * vec4(vUv, depth, 1.0);
  vec3 p = world.xyz / world.w;
  // What is drawn turns with the road under the player, so earlier on everything was turned the other way.
  float turned = -2.0 * uBend * uTravel.z;
  vec2 around = vec2(p.x, p.z - uBendZ);
  vec3 before = vec3(around.x * cos(turned) - around.y * sin(turned), p.y, uBendZ + around.x * sin(turned) + around.y * cos(turned)) + uTravel;
  // Snow can lie higher than the floor of a car, but unlike the car's back it faces up.
  vec3 facing = cross(dFdx(p), dFdy(p));
  bool flat_ = abs(facing.y) > 0.6 * length(facing);
  float amount = 1.0;
  // Height above the road where it is drawn. The way along the bend is close to the straight distance.
  float height = p.y - nsrRoad(uBendZ - sign(uBendZ - p.z) * length(vec2(p.x, p.z - uBendZ))).height;
  bool road = height < 0.06 || (flat_ && height < 0.35);
  if (!road) {
    for (int i = 0; i < ${MAX_VEHICLES}; i++) {
      if (i >= uCount) break;
      vec2 d = p.xz - uPlace[i].xy;
      vec2 local = vec2(d.x * uPlace[i].w - d.y * uPlace[i].z, d.x * uPlace[i].z + d.y * uPlace[i].w);
      if (abs(local.x) < uBox[i].x + 0.25 && abs(local.y) < uBox[i].z + 0.25 && p.y - uGroundY[i] > (flat_ ? 0.4 : uWheels[i].w * 0.6) && p.y - uGroundY[i] < uBox[i].y + 0.35) {
        before = p + uTravel + vec3(0.0, 0.0, uBox[i].w * uShutter);
        // The eye follows cars that move along; only what the player really passes streaks.
        amount = i == 0 ? 0.0 : mix(1.0, 0.3, smoothstep(0.0, 3.0, abs(uBox[i].w)));
        break;
      }
    }
  } else {
    // Dry road moves like everything else, so that nothing marks where it begins.
    // A wet road mostly shows reflections. Their glints sit still on the screen while the asphalt rushes past under them.
    amount = mix(1.0, 0.07, uWetness);
  }
  vec4 then = uWorldToUv * vec4(before, 1.0);
  vec2 pixels = (vUv - then.xy / then.w) * uSize * amount;
  float limit = uSize.y * 0.11;
  float size = length(pixels);
  gl_FragColor = vec4(pixels * min(1.0, limit / max(size, 0.001)), 0.0, 1.0);
}
`;

/** Pass 0 gathers along the whole path with a few scattered taps; pass 1 averages over the gaps they leave. */
const GATHER_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tVelocity;
uniform vec2 uSize;
uniform float uTime;
uniform float uPass;
${drawnGlsl()}
void main() {
  vec2 v = texture2D(tVelocity, inUse(vUv)).xy;
  vec3 centre = texture2D(tColor, inUse(vUv)).rgb;
  float size = length(v);
  if (size < 0.75) {
    gl_FragColor = vec4(centre, 1.0);
    return;
  }
  // Interleaved gradient noise: its error pattern is fine and even, and changes every frame.
  vec2 cell = gl_FragCoord.xy + 5.588 * mod(floor(uTime * 120.0), 64.0);
  float jitter = fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
  int taps = int(clamp(size * 0.5, 5.0, float(TAPS)));
  if (uPass > 0.5) {
    v /= float(taps);
    size /= float(taps);
    taps = min(taps, 5);
    jitter = 0.5;
  }
  vec3 sum = centre;
  float total = 1.0;
  for (int i = 0; i < TAPS; i++) {
    if (i >= taps) break;
    float t = (float(i) + jitter) / float(taps) - 0.5;
    vec2 uv = vUv + v * t / uSize;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    // Only what moves far enough to reach this pixel may smear over it. The hero stands still, so it never does.
    float reach = length(texture2D(tVelocity, inUse(uv)).xy) * 0.5 - abs(t) * (uPass > 0.5 ? 0.0 : size);
    float w = clamp(reach * 0.5 + 1.0, 0.0, 1.0);
    // Holding back single hot pixels avoids dotted trails.
    vec3 c = texture2D(tColor, inUse(uv)).rgb;
    w /= 1.0 + 0.04 * max(c.r, max(c.g, c.b));
    sum += c * w;
    total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}
`;

/** Seconds the shutter stays open, at rest and at full speed feel. 1/60 s at 180 degrees would be 0.008. */
const SHUTTER = [0.003, 0.021] as const;

/** For noise that changes from frame to frame. It stands while the picture does, or it would crawl. */
export const noiseTime = ({ sim, time }: FrameInfo): number => (pictureStands(sim) ? sim.time : time);

/** `strength` is the player's setting for motion blur, 0..1. */
export const shutterAt = ({ sim: { feel } }: FrameInfo, strength: number): number =>
  strength * (SHUTTER[0] + (SHUTTER[1] - SHUTTER[0]) * feel.speed + 0.004 * feel.boost);

export class MotionBlur {
  private readonly velocity = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    format: RGFormat,
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  private readonly part = new DrawnPart();
  private readonly quad = new FullScreenQuad();
  private readonly velocityMaterial: ShaderMaterial;
  private readonly gatherMaterial: ShaderMaterial;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    boxes: VehicleBoxes,
  ) {
    const taps = { low: 7, medium: 9, high: 13, ultra: 21 }[ctx.quality.name];
    const { uBend, uBendZ, uPath, uPathZ, uWetness } = ctx.uniforms;
    this.velocityMaterial = new ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: VELOCITY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null },
        uUvToWorld: { value: new Matrix4() },
        uWorldToUv: { value: new Matrix4() },
        uTravel: { value: new Vector3() },
        uShutter: { value: 0 },
        uSize: { value: this.part.size },
        uShare: this.part.share,
        uLast: this.part.last,
        uBend,
        uBendZ,
        uWetness,
        uPath,
        uPathZ,
        uCount: { value: 0 },
        uPlace: { value: boxes.place },
        uBox: { value: boxes.size },
        uGroundY: { value: boxes.groundY },
        uWheels: { value: boxes.wheels },
      },
    });
    this.gatherMaterial = new ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: GATHER_FRAGMENT,
      defines: { TAPS: taps },
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tVelocity: { value: this.velocity.texture },
        uSize: { value: this.part.size },
        uShare: this.part.share,
        uLast: this.part.last,
        uTime: { value: 0 },
        uPass: { value: 0 },
      },
    });
    this.boxes = boxes;
  }

  private readonly boxes: VehicleBoxes;

  setSize(drawn: Size, full: Size): void {
    this.part.set(drawn, full, this.velocity);
  }

  /** Blurs `color` in place, with `spare` as working memory. */
  apply(scene: WebGLRenderTarget, color: WebGLRenderTarget, spare: WebGLRenderTarget, uvToWorld: Matrix4, frame: FrameInfo): void {
    const { player } = frame.sim;
    const strength = this.ctx.settings.motionBlur;
    if (strength <= 0 || Math.abs(player.speed) < 1) return;
    const shutter = shutterAt(frame, strength);
    const u = this.velocityMaterial.uniforms as Record<string, { value: any }>;
    u['tDepth']!.value = scene.depthTexture;
    (u['uUvToWorld']!.value as Matrix4).copy(uvToWorld);
    (u['uWorldToUv']!.value as Matrix4).copy(uvToWorld).invert();
    // The camera follows the car sideways with a lag.
    (u['uTravel']!.value as Vector3).set(sideways(player) * 0.5 * shutter, 0, -player.speed * shutter);
    u['uShutter']!.value = shutter;
    u['uCount']!.value = this.boxes.count;
    this.draw(this.velocityMaterial, this.velocity);
    const g = this.gatherMaterial.uniforms;
    g['tColor']!.value = color.texture;
    g['uTime']!.value = noiseTime(frame);
    g['uPass']!.value = 0;
    this.draw(this.gatherMaterial, spare);
    g['tColor']!.value = spare.texture;
    g['uPass']!.value = 1;
    this.draw(this.gatherMaterial, color);
  }

  /** Builds both shaders and the targets before the car first moves. */
  warm(color: WebGLRenderTarget, spare: WebGLRenderTarget): void {
    this.draw(this.velocityMaterial, this.velocity);
    this.gatherMaterial.uniforms['tColor']!.value = color.texture;
    this.draw(this.gatherMaterial, spare);
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }
}
