import { HalfFloatType, Matrix4, NearestFilter, RGFormat, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { GameContext } from '../core/types';
import { FULLSCREEN_VERTEX } from './postShaders';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/**
 * Horizon-based ambient occlusion from depth at half resolution, plus the shade under every vehicle.
 * The shade is computed from the vehicle's box, because a hovering car is too far from the road for screen-space methods.
 */
const OCCLUSION_FRAGMENT = /* glsl */ `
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
uniform vec4 uWheels[${MAX_VEHICLES}];

vec3 worldAt(vec2 uv) {
  vec4 p = uUvToWorld * vec4(uv, textureLod(tDepth, uv, 0.0).r, 1.0);
  return p.xyz / p.w;
}

void main() {
  vec3 p = worldAt(vUv);
  float dist = distance(p, uCamera);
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
  // The road only: a tyre shaded as well would vanish into its own shadow.
  if (p.y < 0.04) {
    // Water keeps mirroring in the shade; only the light on the asphalt is lost.
    float shade = mix(1.0, 0.4, uWetness);
    for (int i = 0; i < ${MAX_VEHICLES}; i++) {
      if (i >= uCount) break;
      vec2 d = p.xz - uPlace[i].xy;
      vec2 local = abs(vec2(d.x * uPlace[i].w - d.y * uPlace[i].z, d.x * uPlace[i].z + d.y * uPlace[i].w));
      vec2 q = local - uBox[i].xz + 0.35;
      float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      if (edge > 1.0) continue;
      // The lower the car, the darker and sharper its shade.
      float gap = uWheels[i].w;
      open_ *= 1.0 - shade * mix(0.78, 0.62, smoothstep(0.1, 0.35, gap)) * smoothstep(0.25 + gap, -0.5, edge);
      // Where a tyre meets the road there is no light at all.
      vec2 tyre = vec2(local.x - uWheels[i].x, 0.0);
      float along = d.x * uPlace[i].z + d.y * uPlace[i].w;
      tyre.y = min(abs(along - uWheels[i].y), abs(along - uWheels[i].z));
      open_ *= 1.0 - mix(0.8, 0.6, uWetness) * exp(-dot(tyre * vec2(5.5, 4.0), tyre * vec2(5.5, 4.0)));
    }
  }
  gl_FragColor = vec4(open_, dist, 0.0, 1.0);
}
`;

const BLUR_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tOcclusion;
uniform vec2 uSize;
void main() {
  float here = texture2D(tOcclusion, vUv).g;
  float sum = 0.0;
  float total = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec2 s = texture2D(tOcclusion, vUv + (vec2(float(x), float(y)) + 0.5) / uSize).rg;
      float w = max(0.0, 1.0 - abs(s.g - here) / (0.03 * here + 0.05)) + 0.0001;
      sum += s.r * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum / total, here, 0.0, 1.0);
}
`;

export class Occlusion {
  private readonly raw = target();
  private readonly smooth = target();
  private readonly quad = new FullScreenQuad();
  private readonly size = new Vector2();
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
      fragmentShader: OCCLUSION_FRAGMENT,
      defines: { DIRECTIONS: directions, STEPS: steps },
      uniforms: {
        tDepth: { value: null },
        uUvToWorld: { value: new Matrix4() },
        uCamera: { value: new Vector3() },
        uSize: { value: this.size },
        uScale: { value: 1 },
        uCount: { value: 0 },
        uWetness: ctx.uniforms.uWetness,
        uPlace: { value: boxes.place },
        uBox: { value: boxes.size },
        uWheels: { value: boxes.wheels },
      },
    });
    this.blur = new ShaderMaterial({
      ...options,
      fragmentShader: BLUR_FRAGMENT,
      uniforms: { tOcclusion: { value: this.raw.texture }, uSize: { value: this.size } },
    });
  }

  setSize(width: number, height: number): void {
    this.size.set(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
    this.raw.setSize(this.size.x, this.size.y);
    this.smooth.setSize(this.size.x, this.size.y);
  }

  /** Red is the share of open sky, green the distance in metres. Half resolution. */
  render(depth: Texture | null, uvToWorld: Matrix4): Texture {
    const { camera } = this.ctx;
    const u = this.solve.uniforms as Record<string, { value: any }>;
    u['tDepth']!.value = depth;
    (u['uUvToWorld']!.value as Matrix4).copy(uvToWorld);
    (u['uCamera']!.value as Vector3).copy(camera.position);
    u['uScale']!.value = (camera.projectionMatrix.elements[5]! * this.size.y) / 2;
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
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
}
