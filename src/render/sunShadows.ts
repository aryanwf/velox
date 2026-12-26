import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { MapEnvironment } from '../core/environment';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';

export const MAX_CASCADES = 4;
/** A layer of its own, switched on for casters only while the shadow maps are drawn. */
const CAST = 31;
/** Metres above the street from which trees, towers and ridges still cast. */
const TALL = 260;

/** Read by nsrSunlight() below, in the surfaces and in the shafts. */
export interface SunUniforms {
  readonly uSunMap: IUniform<Texture | null>;
  /** World to 0..1 within each cascade. */
  readonly uSunMatrix: IUniform<Matrix4[]>;
  /** Metres per texel of each cascade. */
  readonly uSunTexel: IUniform<number[]>;
  /** Width of the soft edge, metres. */
  readonly uSunSoft: IUniform<number>;
}

export function createSunUniforms(): SunUniforms {
  return {
    uSunMap: { value: null },
    uSunMatrix: { value: Array.from({ length: MAX_CASCADES }, () => new Matrix4()) },
    uSunTexel: { value: new Array<number>(MAX_CASCADES).fill(1) },
    uSunSoft: { value: 0.5 },
  };
}

/**
 * Share of the sun that reaches a point, 0..1. Positions are the ones drawn on screen, and casters are drawn with the
 * vertex code of their own material, so shadows follow the bends of the road whatever that code does.
 */
export const sunlightGlsl = (cascades: number, taps: number): string => /* glsl */ `
uniform highp sampler2DShadow uSunMap;
uniform mat4 uSunMatrix[${MAX_CASCADES}];
uniform float uSunTexel[${MAX_CASCADES}];
uniform float uSunSoft;

float nsrSunlight(vec3 at, vec3 normalWorld) {
  float lit = 0.0;
  float left = 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uSunMap, 0));
  for (int i = 0; i < ${cascades}; i++) {
    vec3 p = (uSunMatrix[i] * vec4(at + normalWorld * uSunTexel[i] * 1.6, 1.0)).xyz;
    vec2 off = abs(p.xy * 2.0 - 1.0);
    // Fades into the next cascade before this one ends.
    float inside = smoothstep(0.98, 0.86, max(off.x, off.y)) * step(p.z, 1.0);
    if (inside <= 0.0) continue;
    float radius = clamp(uSunSoft * 0.5 / uSunTexel[i], 0.8, 5.0);
    vec2 centre = vec2((p.x + float(i)) / ${cascades.toFixed(1)}, p.y);
    float sum = 0.0;
    // A fixed spiral: no noise, so nothing crawls. The hardware blends 2x2 texels per tap, which closes the gaps.
    for (int k = 0; k < ${taps}; k++) {
      float r = sqrt((float(k) + 0.5) / ${taps.toFixed(1)}) * radius;
      float a = float(k) * 2.39996;
      sum += textureLod(uSunMap, vec3(centre + vec2(cos(a), sin(a)) * r * texel, p.z), 0.0);
    }
    lit += left * inside * sum / ${taps.toFixed(1)};
    left *= 1.0 - inside;
    if (left < 0.01) break;
  }
  return lit + left;
}
`;

interface Caster {
  readonly mesh: Mesh;
  readonly material: Mesh['material'];
  readonly culled: boolean;
}

/** Cascaded shadow maps for one sun, side by side in a single depth texture. */
export class SunShadows {
  private readonly target: WebGLRenderTarget;
  private readonly cameras: OrthographicCamera[];
  private readonly casters: Caster[] = [];
  private readonly direction = new Vector3();
  private readonly corner = new Vector3();
  private readonly centre = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly toUnit = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private readonly size: number;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly environment: MapEnvironment,
    private readonly uniforms: SunUniforms,
    private readonly twinOf: (material: Material) => Material | null,
  ) {
    const { reach, mapSize, softness } = environment.shadows!;
    if (reach.length < 1 || reach.length > MAX_CASCADES) throw new Error(`Shadows need 1 to ${MAX_CASCADES} cascades, not ${reach.length}`);
    const scale = { low: 0.5, medium: 0.5, high: 1, ultra: 1 }[ctx.quality.name];
    this.size = Math.min(Math.round(mapSize * scale), Math.floor(renderer.capabilities.maxTextureSize / reach.length));
    const depth = new DepthTexture(this.size * reach.length, this.size, UnsignedIntType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    this.target = new WebGLRenderTarget(this.size * reach.length, this.size, { depthTexture: depth });
    this.target.scissorTest = true;
    this.cameras = reach.map(() => {
      const camera = new OrthographicCamera();
      camera.layers.set(CAST);
      return camera;
    });
    uniforms.uSunSoft.value = softness;
    uniforms.uSunMap.value = depth;
  }

  render(): void {
    const { renderer, uniforms, environment, size } = this;
    if (environment.sun.intensity <= 0) return;
    this.direction.copy(environment.sun.direction).normalize();
    this.prepareCasters();
    const { autoClear } = renderer;
    renderer.autoClear = true;
    let near = 0;
    this.cameras.forEach((camera, i) => {
      const far = environment.shadows!.reach[i]!;
      this.fit(camera, i, near, far);
      near = far * 0.8;
      this.target.viewport.set(i * size, 0, size, size);
      this.target.scissor.set(i * size, 0, size, size);
      renderer.setRenderTarget(this.target);
      renderer.render(this.ctx.scene, camera);
      uniforms.uSunMatrix.value[i]!.copy(this.toUnit).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    });
    renderer.autoClear = autoClear;
    for (const { mesh, material, culled } of this.casters) {
      mesh.material = material;
      mesh.frustumCulled = culled;
      mesh.layers.disable(CAST);
    }
    this.casters.length = 0;
  }

  private prepareCasters(): void {
    const cast = (1 << LAYER.SHARED) | (1 << LAYER.DETAIL) | (1 << LAYER.FULL);
    this.ctx.scene.traverseVisible((object: Object3D) => {
      if (!(object instanceof Mesh) || (object.layers.mask & cast) === 0 || Array.isArray(object.material)) return;
      const twin = this.twinOf(object.material as Material);
      if (!twin) return;
      this.casters.push({ mesh: object, material: object.material, culled: object.frustumCulled });
      object.material = twin;
      // Bounding spheres do not know about the bends of the road.
      object.frustumCulled = false;
      object.layers.enable(CAST);
    });
  }

  /** Fits a camera around the part of the view between two distances. */
  private fit(camera: OrthographicCamera, index: number, near: number, far: number): void {
    const view = this.ctx.camera;
    const radius = this.around(view, near, far);
    const texel = (2 * radius) / this.size;
    this.uniforms.uSunTexel.value[index] = texel;
    // Moving in whole texels keeps the edges of shadows still while the camera drives.
    this.right.set(0, 1, 0).cross(this.direction);
    if (this.right.lengthSq() < 1e-4) this.right.set(1, 0, 0);
    this.right.normalize();
    this.up.copy(this.direction).cross(this.right);
    const snap = (axis: Vector3) => {
      const at = this.centre.dot(axis);
      this.centre.addScaledVector(axis, Math.round(at / texel) * texel - at);
    };
    snap(this.right);
    snap(this.up);
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0;
    camera.far = 2 * radius + TALL;
    camera.updateProjectionMatrix();
    camera.up.copy(this.up);
    camera.position.copy(this.centre).addScaledVector(this.direction, radius + TALL);
    camera.lookAt(this.centre);
    camera.updateMatrixWorld();
  }

  /** Sets `centre` and returns the radius of a sphere around that part of the view. */
  private around(view: PerspectiveCamera, near: number, far: number): number {
    const tan = Math.tan((view.fov * Math.PI) / 360);
    const spread = tan * tan * (1 + view.aspect * view.aspect);
    // The sphere through the near and far corners, centred on the line of sight.
    const along = Math.min(far, ((near + far) * (1 + spread)) / 2);
    const exact = Math.hypot(far - along, far * Math.sqrt(spread));
    view.getWorldDirection(this.corner);
    this.centre.setFromMatrixPosition(view.matrixWorld).addScaledVector(this.corner, along);
    // In steps, or the texels would grow and shrink with the field of view.
    return 2 ** (Math.ceil(Math.log2(exact) * 6) / 6);
  }
}
