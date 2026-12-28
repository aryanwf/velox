import { HalfFloatType, Matrix4, NearestFilter, RGBAFormat, ShaderMaterial, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { GameContext } from '../core/types';
import { drawnGlsl, DrawnPart, scaledSize, type Size } from './drawnSize';
import { FULLSCREEN_VERTEX } from './postShaders';
import { SUNLIT_GLSL, type ShadowUniforms } from './mapShadows';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/**
 * Horizon-based ambient occlusion from depth at half resolution, plus the shade under every vehicle.
 * The shade is computed from the vehicle's box, because a hovering car is too far from the road for screen-space methods.
 */
const occlusionFragment = (shafts: boolean) => /* glsl */ `
${shafts ? SUNLIT_GLSL : ''}
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 uUvToWorld;
uniform vec3 uCamera;
uniform vec2 uSize;
/** Pixels that one metre covers at a distance of one metre. */
uniform float uScale;
uniform int uCount;
uniform float uWetness;
uniform vec4 uPlace[${MAX_VEHICLES}];
uniform vec4 uBox[${MAX_VEHICLES}];
uniform float uGroundY[${MAX_VEHICLES}];
uniform float uShafts;
uniform vec3 uSunDirection;
uniform vec4 uWheels[${MAX_VEHICLES}];
/** Half a pixel of this pass lies between two of the depth. */
uniform vec2 uNudge;
${drawnGlsl()}
vec3 worldAt(vec2 uv) {
  vec4 p = uUvToWorld * vec4(uv, textureLod(tDepth, inUse(uv + uNudge), 0.0).r, 1.0);
  return p.xyz / p.w;
}

void main() {
  vec3 p = worldAt(vUv);
  float dist = distance(p, uCamera);
  vec3 facing = cross(dFdx(p), dFdy(p));
  bool flat_ = abs(facing.y) > 0.6 * length(facing);
  float open_ = 1.0;
  if (dist < 70.0) {
    // Of the two neighbours on each axis, the closer one lies on the same surface.
    vec2 px = 1.0 / uSize;
    vec3 r = worldAt(vUv + vec2(px.x, 0.0)) - p;
    vec3 l = p - worldAt(vUv - vec2(px.x, 0.0));
    vec3 u = worldAt(vUv + vec2(0.0, px.y)) - p;
    vec3 d = p - worldAt(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(d, d) ? u : d));
    float reach = clamp(1.1 * uScale / dist, 4.0, uSize.y * 0.12);
    // The same sixteen directions repeat every 4x4 pixels, which the blur after this averages out.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
    float turn = (cell.x + cell.y * 4.0) / 16.0;
    float jitter = fract(turn * 7.0 + 0.31);
    float sum = 0.0;
    for (int i = 0; i < DIRECTIONS; i++) {
      float a = (float(i) + turn) * 6.28318 / float(DIRECTIONS);
      vec2 dir = vec2(cos(a), sin(a)) * reach * px;
      float horizon = 0.12;
      for (int k = 0; k < STEPS; k++) {
        float t = (float(k) + 0.35 + 0.65 * jitter) / float(STEPS);
        vec3 v = worldAt(vUv + dir * t * t) - p;
        float len = length(v);
        horizon = max(horizon, dot(v, n) / max(len, 0.001) * clamp(1.4 - len / 1.1, 0.0, 1.0));
      }
      sum += horizon - 0.12;
    }
    open_ = 1.0 - clamp(sum / float(DIRECTIONS) * 1.5, 0.0, 0.85) * smoothstep(70.0, 35.0, dist);
  }
  float under = 1.0;
  // The road only: a tyre shaded as well would vanish into its own shadow.
  {
    // Water keeps mirroring in the shade; only the light on the asphalt is lost.
    float shade = mix(1.0, 0.55, uWetness);
    for (int i = 0; i < ${MAX_VEHICLES}; i++) {
      if (i >= uCount) break;
      // Snow is not flat: anything below the floor of the car counts as ground.
      float above = p.y - uGroundY[i];
      if (above > (flat_ ? 0.35 : 0.04) || above < -0.4) continue;
      vec2 d = p.xz - uPlace[i].xy;
      vec2 local = abs(vec2(d.x * uPlace[i].w - d.y * uPlace[i].z, d.x * uPlace[i].z + d.y * uPlace[i].w));
      vec2 q = local - uBox[i].xz + 0.35;
      float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      if (edge > 1.0) continue;
      // The lower the car, the darker and sharper its shade.
      float gap = uWheels[i].w;
      under *= 1.0 - shade * mix(0.78, 0.62, smoothstep(0.1, 0.35, gap)) * smoothstep(0.25 + gap, -0.5, edge);
      // Where a tyre meets the road there is no light at all.
      vec2 tyre = vec2(local.x - uWheels[i].x, 0.0);
      float along = d.x * uPlace[i].z + d.y * uPlace[i].w;
      tyre.y = min(abs(along - uWheels[i].y), abs(along - uWheels[i].z));
      under *= 1.0 - mix(0.8, 0.6, uWetness) * exp(-dot(tyre * vec2(5.5, 4.0), tyre * vec2(5.5, 4.0)));
    }
  }
  float shaft = 0.0;
  ${shafts ? /* glsl */ `
  if (uShafts > 0.0) {
    vec3 dir = (p - uCamera) / dist;
    float end = min(dist, 140.0);
    // The start is shifted in a 4x4 pattern, which the blur after this averages out.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
    float shift = (mod(cell.x * 5.0 + cell.y * 9.0, 16.0) + 0.5) / 16.0;
    for (int i = 0; i < 14; i++) {
      // Closer together near the camera, where shafts are wide on screen.
      float a = (float(i) + shift) / 14.0;
      float t = end * a * a;
      shaft += nsrSunlit(uCamera + dir * t) * exp(-t * 0.012) * 2.0 * a * end / 14.0;
    }
    // Air scatters mostly forwards: shafts show against the sun.
    shaft *= uShafts * (0.06 + 0.94 * pow(max(dot(dir, uSunDirection), 0.0), 6.0)) * 0.012;
  }` : ''}
  gl_FragColor = vec4(open_, dist, shaft, under);
}
`;

const BLUR_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tOcclusion;
uniform vec2 uSize;
uniform vec2 uNudge;
${drawnGlsl()}
void main() {
  float here = texture2D(tOcclusion, inUse(vUv)).g;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec4 s = texture2D(tOcclusion, inUse(vUv + (vec2(float(x), float(y)) + 0.5) / uSize + uNudge));
      float w = max(0.0, 1.0 - abs(s.g - here) / (0.03 * here + 0.05)) + 0.0001;
      sum += s.rba * w;
      total += w;
    }
  }
  sum /= total;
  gl_FragColor = vec4(sum.x, here, sum.y, sum.z);
}
`;

export class Occlusion {
  private readonly raw = target();
  private readonly smooth = target();
  private readonly quad = new FullScreenQuad();
  /** The part of the scene's depth that is read, and of the half-size buffers that is drawn into. */
  private readonly scene = new DrawnPart();
  private readonly half = new DrawnPart();
  private readonly solve: ShaderMaterial;
  private readonly blur: ShaderMaterial;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly boxes: VehicleBoxes,
  ) {
    const [directions, steps] = { low: [3, 3], medium: [4, 3], high: [5, 4], ultra: [8, 5] }[ctx.quality.name] as [number, number];
    const options = { vertexShader: FULLSCREEN_VERTEX, depthTest: false, depthWrite: false };
    this.solve = new ShaderMaterial({
      ...options,
      fragmentShader: occlusionFragment(false),
      defines: { DIRECTIONS: directions, STEPS: steps },
      uniforms: {
        tDepth: { value: null },
        uUvToWorld: { value: new Matrix4() },
        uCamera: { value: new Vector3() },
        uSize: { value: this.half.size },
        uShare: this.scene.share,
        uLast: this.scene.last,
        uNudge: this.scene.nudge,
        uScale: { value: 1 },
        uCount: { value: 0 },
        uWetness: ctx.uniforms.uWetness,
        uPlace: { value: boxes.place },
        uBox: { value: boxes.size },
        uGroundY: { value: boxes.groundY },
        uWheels: { value: boxes.wheels },
        uShafts: { value: 0 },
        uSunDirection: { value: new Vector3() },
      },
    });
    this.blur = new ShaderMaterial({
      ...options,
      fragmentShader: BLUR_FRAGMENT,
      uniforms: { tOcclusion: { value: this.raw.texture }, uSize: { value: this.half.size }, uShare: this.half.share, uLast: this.half.last, uNudge: this.half.nudge },
    });
  }

  setSize(drawn: Size, full: Size): void {
    this.scene.set(drawn, full);
    this.half.set(scaledSize(drawn, 0.5), scaledSize(full, 0.5), this.raw, this.smooth);
  }

  /** Shafts of sunlight between trees and houses, for maps whose sun casts shadows. Call before the first frame. */
  useSun(shadows: ShadowUniforms): void {
    Object.assign(this.solve.uniforms, shadows);
    this.solve.fragmentShader = occlusionFragment(true);
    this.solve.needsUpdate = true;
  }

  setShafts(strength: number, direction: Vector3): void {
    this.solve.uniforms['uShafts']!.value = strength;
    (this.solve.uniforms['uSunDirection']!.value as Vector3).copy(direction).normalize();
  }

  /** Red is the share of open sky, green the distance in metres, blue the sunlit air in front. Half resolution. */
  render(depth: Texture | null, uvToWorld: Matrix4): Texture {
    const { camera } = this.ctx;
    const u = this.solve.uniforms as Record<string, { value: any }>;
    u['tDepth']!.value = depth;
    (u['uUvToWorld']!.value as Matrix4).copy(uvToWorld);
    (u['uCamera']!.value as Vector3).copy(camera.position);
    u['uScale']!.value = (camera.projectionMatrix.elements[5]! * this.half.size.y) / 2;
    u['uCount']!.value = this.boxes.count;
    this.draw(this.solve, this.raw);
    this.draw(this.blur, this.smooth);
    return this.smooth.texture;
  }

  private draw(material: ShaderMaterial, to: WebGLRenderTarget): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }
}

function target(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
}
